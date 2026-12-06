/** Normalize only verified legacy province names in provider text; leave user input untouched. */
export function currentAdministrativeAddress(address: string): string {
  // National Assembly Resolution 175/2024/QH15 established centrally governed Huế on 2025-01-01.
  return address.replace(/tỉnh Thừa Thiên Huế/giu, 'thành phố Huế')
    .replace(/Thừa Thiên Huế/giu, 'Huế');
}
