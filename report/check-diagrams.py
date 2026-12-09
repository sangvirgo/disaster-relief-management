from pathlib import Path
from pypdf import PdfReader
from PIL import Image, ImageDraw
import re, subprocess, sys
root=Path(__file__).resolve().parent
out=root.parent/'tmp'/'report-diagram-review-20261209-b';out.mkdir(parents=True,exist_ok=True)
pdf=PdfReader(root/'main.pdf')
aux=(root/'main.aux').read_text(encoding='utf8')
labels=['uc-response','uc-logistics','seq-sos','seq-mission','seq-receipt','seq-distribution','class-response','class-logistics','state-request','state-mission','state-distribution','architecture']
pages={}
keys=sys.argv[1:] or ['dia:'+x for x in labels]+re.findall(r'\\label\{(fig:erd-[^}]+)\}',(root/'main.tex').read_text(encoding='utf8'))
for key in keys:
 m=re.search(r'\\newlabel\{'+re.escape(key)+r'\}\{\{([^}]+)\}\{([^}]+)\}',aux)
 if m:
  pattern=(r'Sơ đồ\s+' if key.startswith('dia:') else r'Hình\s+')+re.escape(m[1])+r'\s*:'
  page=next(i for i,p in enumerate(pdf.pages) if re.search(pattern,p.extract_text()))
  pages[page]=m[1]+' '+key
for page in pages:
 subprocess.run(['pdftoppm','-f',str(page+1),'-l',str(page+1),'-singlefile','-scale-to','1600','-png',str(root/'main.pdf'),str(out/f'page-{page+1:03}')],capture_output=True,check=True)
items=list(pages.items())
for start in range(0,len(items),4):
 sheet=Image.new('RGB',(1200,1760),'#dddddd');d=ImageDraw.Draw(sheet)
 for j,(p,title) in enumerate(items[start:start+4]):
  im=Image.open(out/f'page-{p+1:03}.png');im.thumbnail((590,835))
  x=(j%2)*600;y=(j//2)*880
  sheet.paste(im,(x,y+30));d.text((x+10,y+8),title,fill='black')
 sheet.save(out/f'sheet-{start//4+1}.jpg')
print(pages)
print('PDF pages:',len(pdf.pages))
