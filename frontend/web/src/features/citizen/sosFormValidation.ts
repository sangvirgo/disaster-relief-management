export function shouldShowClientValidation(attempted: boolean, touched: boolean): boolean {
  return attempted || touched;
}
