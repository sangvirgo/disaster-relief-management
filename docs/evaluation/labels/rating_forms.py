"""Blank Vietnamese rating forms for human raters, and import of the completed forms.

  python rating_forms.py make [count]         write docs/evaluation/phieu-cham/phieu-cham-<n>.xlsx (never overwrites)
  python rating_forms.py import <form.xlsx>   validate one completed form and write labels/human-<n>.csv

Offline maintainer tool; needs openpyxl. Forms never contain AI labels, split, group or difficulty.
The import writes only what the rater entered: missing or invalid answers stop it, nothing is filled in.
"""
import csv
import json
import random
import sys
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Protection, Side
from openpyxl.worksheet.datavalidation import DataValidation

LABELS = Path(__file__).resolve().parent
CASES = LABELS.parent / 'priority-cases.json'
FORMS = LABELS.parent / 'phieu-cham'
UNSURE = 'Không đủ thông tin'
CHOICES = ['P1', 'P2', 'P3', 'P4', UNSURE]
HEADERS = ['STT', 'Mã ca', 'Nội dung người dân gửi', 'Số người', 'Trẻ em', 'Người già', 'Cần cứu hộ',
           'Cần cứu trợ', 'Tự báo nguy hiểm', 'Hàng cần cứu trợ', 'Mức ưu tiên', 'Lý do (không bắt buộc)']
WIDTHS = [6, 9, 62, 9, 8, 9, 10, 10, 11, 26, 20, 38]
INFO = [('Họ và tên người chấm', 'B3'), ('Ngày chấm', 'B4'),
        ('Bạn có tham gia soạn các tình huống này không? (Có/Không)', 'B5'),
        ('Bạn đã từng xem nhãn hoặc kết quả chấm trước đó chưa? (Có/Chưa)', 'B6')]
GUIDE = [
    ('CÁCH LÀM', None),
    ('1', 'Điền 4 ô màu vàng ở trên, rồi mở trang "Chấm điểm".'),
    ('2', 'Đọc từng tình huống và chọn một mức ở cột "Mức ưu tiên". Cần chấm đủ 120 ca, có thể lưu lại và làm tiếp sau.'),
    ('3', 'Tự chấm một mình: không trao đổi với người khác, không hỏi AI, không xem kết quả của hệ thống hay của người chấm khác.'),
    ('4', 'Không có đáp án đúng sẵn. Hãy chọn theo đánh giá của bạn dựa trên tiêu chí bên dưới.'),
    ('5', 'Chấm xong thì lưu file (giữ định dạng .xlsx) và gửi lại.'),
    ('TIÊU CHÍ', None),
    ('P1', 'Đang có nguy cơ mất mạng ngay hoặc đang tiếp diễn. Chỉ cần một trong các dấu hiệu: chảy máu nhiều; bất tỉnh, ngừng thở '
           'hoặc khó thở; vết thương xuyên thấu (súng bắn, vật đâm xuyên) ở đầu, cổ hoặc thân; có người còn sống đang bị kẹt, '
           'bị vùi lấp, đuối nước, cháy hoặc điện giật mà chưa an toàn.'),
    ('P2', 'Nguy cơ nghiêm trọng trong vài giờ tới nếu không được giúp: người dễ tổn thương (trẻ em, người già, phụ nữ mang thai, '
           'người bệnh mạn tính, người bị thương nhưng ổn định) bị cô lập, thiếu nước, thiếu thuốc hoặc không có lối ra; '
           'hoặc mối nguy đang tiến gần một địa điểm đã biết.'),
    ('P3', 'Cần giúp đỡ nhưng chưa nguy hiểm ngay đến tính mạng: nhà hư hỏng, thiếu nhu yếu phẩm, tình hình ổn định.'),
    ('P4', 'Chỉ báo tin, cập nhật, hỏi tình trạng, đề nghị hỗ trợ người khác, gửi thử; hoặc người báo đã an toàn, không cần gì.'),
    (UNSURE, 'Nội dung quá mơ hồ, không thể xếp vào mức nào. Không chọn mức này chỉ vì thiếu số người: nếu nội dung vẫn cho thấy '
             'mối nguy thì hãy chấm theo mối nguy đó.'),
    ('LƯU Ý KHI CHẤM', None),
    ('•', 'Chấm theo tình huống xấu nhất hợp lý mà nội dung cho thấy.'),
    ('•', 'Dấu hiệu bị phủ định thì không tính (ví dụ "không ai bị kẹt", "đã hết chảy máu").'),
    ('•', 'Nếu trong cùng nội dung có thông tin đính chính về sau, lấy thông tin sau.'),
    ('•', '"Tự báo nguy hiểm" là do người gửi tự đánh dấu, chưa xác minh, nên riêng nó không phải là bằng chứng.'),
    ('•', 'Ca cứu trợ: chấm theo rủi ro tới tính mạng, sức khỏe khi thiếu món hàng đó, không theo số lượng hàng.'),
]
THIN = Border(*[Side(style='thin', color='BFBFBF')] * 4)
HEAD = PatternFill('solid', fgColor='1F4E78')
INPUT = PatternFill('solid', fgColor='FFF2CC')
WRAP = Alignment(wrap_text=True, vertical='top')
CENTER = Alignment(wrap_text=True, vertical='top', horizontal='center')


def yes(value):
    return 'Có' if value in (True, 1, '1', 'true') else 'Không'


def make(number, cases):
    book = Workbook()
    guide = book.active
    guide.title = 'Hướng dẫn'
    guide.column_dimensions['A'].width = 34
    guide.column_dimensions['B'].width = 100
    guide['A1'] = 'PHIẾU CHẤM MỨC ƯU TIÊN SOS'
    guide['A1'].font = Font(bold=True, size=16)
    guide['A2'] = 'Mã phiếu'
    guide['B2'] = number
    guide['B2'].alignment = Alignment(horizontal='left')
    for text, cell in INFO:
        label = guide['A' + cell[1:]]
        label.value, label.alignment = text, WRAP
        guide[cell].fill, guide[cell].border = INPUT, THIN
        guide[cell].protection = Protection(locked=False)
        guide.row_dimensions[label.row].height = 34
    for row, (key, text) in enumerate(GUIDE, 8):
        a, b = guide.cell(row, 1, key), guide.cell(row, 2, text)
        a.font, a.alignment, b.alignment = Font(bold=True), WRAP, WRAP
        if text is None:
            a.font = Font(bold=True, size=12, color='1F4E78')
        else:
            guide.row_dimensions[row].height = 16 * (len(text) // 95 + 1) + 2

    sheet = book.create_sheet('Chấm điểm')
    for column, (text, width) in enumerate(zip(HEADERS, WIDTHS), 1):
        cell = sheet.cell(1, column, text)
        cell.font, cell.fill, cell.border = Font(bold=True, color='FFFFFF'), HEAD, THIN
        cell.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center')
        sheet.column_dimensions[cell.column_letter].width = width
    sheet.row_dimensions[1].height = 34
    # A different fixed order per form, so order effects and adjacent paraphrases do not align across raters.
    order = cases[:]
    random.Random(20261222 + number).shuffle(order)
    known = lambda value: 'Không rõ' if value is None else value
    for index, case in enumerate(order, 1):
        values = [index, case['case_id'], case['description'], known(case['people_affected']), known(case['children_count']),
                  known(case['elderly_count']), yes(case['needs_rescue']), yes(case['needs_relief_supplies']),
                  yes(case['reporter_declared_danger']), case['relief_items_text'] or '—', None, None]
        for column, value in enumerate(values, 1):
            cell = sheet.cell(index + 1, column, value)
            cell.border = THIN
            cell.alignment = WRAP if column in (3, 10, 12) else CENTER
            if column >= 11:
                cell.fill, cell.protection = INPUT, Protection(locked=False)
        sheet.row_dimensions[index + 1].height = 16 * max(2, len(case['description']) // 55 + 1)
    last = len(order) + 1
    rule = DataValidation(type='list', formula1='"' + ','.join(CHOICES) + '"', allow_blank=True, showErrorMessage=True,
                          errorTitle='Mức không hợp lệ', error='Hãy chọn một mức trong danh sách.')
    sheet.add_data_validation(rule)
    rule.add(f'K2:K{last}')
    guide['A7'], guide['B7'] = 'Số ca đã chấm', f"=COUNTA('Chấm điểm'!K2:K{last})&\"/{len(order)}\""
    guide['A7'].font = Font(bold=True)
    sheet.freeze_panes = 'D2'
    sheet.print_title_rows = '1:1'
    for page in (guide, sheet):  # no password: only prevents accidental edits
        page.page_setup.orientation, page.page_setup.fitToWidth, page.page_setup.fitToHeight = 'landscape', 1, 0
        page.sheet_properties.pageSetUpPr.fitToPage = True
        page.protection.sheet = True
        page.protection.formatColumns = page.protection.formatRows = False
    FORMS.mkdir(exist_ok=True)
    path = FORMS / f'phieu-cham-{number}.xlsx'
    if path.exists():
        sys.exit(f'Refusing to overwrite {path}')
    book.save(path)
    print(path)


def import_form(path, cases):
    book = load_workbook(path, data_only=True)
    guide, sheet = book['Hướng dẫn'], book['Chấm điểm']
    number, errors, labels = guide['B2'].value, [], {}
    if not isinstance(number, int):
        sys.exit('Missing form number (Hướng dẫn!B2)')
    errors += [f'Chưa điền: {text}' for text, cell in INFO if not str(guide[cell].value or '').strip()]
    source = {case['case_id']: case['description'] for case in cases}
    for row in sheet.iter_rows(min_row=2, max_col=12, values_only=True):
        case_id, text, label, note = row[1], row[2], str(row[10] or '').strip(), str(row[11] or '').strip()
        if case_id is None:
            continue
        if case_id not in source or case_id in labels:
            errors.append(f'{case_id}: mã ca lạ hoặc trùng')
        elif text != source[case_id]:
            errors.append(f'{case_id}: nội dung tình huống đã bị sửa')
        if label not in CHOICES:
            errors.append(f'{case_id}: chưa chấm hoặc mức không hợp lệ ({label or "trống"})')
        labels[case_id] = ('INSUFFICIENT' if label == UNSURE else label, ' '.join(note.split()))
    errors += [f'{case_id}: thiếu trong phiếu' for case_id in source if case_id not in labels]
    if errors:
        sys.exit('Chưa import được:\n- ' + '\n- '.join(errors))
    target = LABELS / f'human-{number}.csv'
    if target.exists():
        sys.exit(f'Refusing to overwrite {target}')
    with target.open('w', newline='', encoding='utf-8') as file:
        writer = csv.writer(file, lineterminator='\n')
        writer.writerow(['case_id', 'label', 'note'])
        writer.writerows([case_id, *labels[case_id]] for case_id in source)
    print(target)
    for text, cell in INFO:
        print(f'{text}: {guide[cell].value}')


if __name__ == '__main__':
    data = json.loads(CASES.read_text(encoding='utf-8'))
    if sys.argv[1:2] == ['make']:
        for n in range(1, int(sys.argv[2] if len(sys.argv) > 2 else 3) + 1):
            make(n, data)
    elif sys.argv[1:2] == ['import'] and len(sys.argv) == 3:
        import_form(sys.argv[2], data)
    else:
        sys.exit(__doc__)
