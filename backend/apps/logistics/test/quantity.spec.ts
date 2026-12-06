import { assertQuantityCap, quantityUnits, validateQuantity } from '../src/common/quantity';

describe('quantityUnits', () => {
  it('accepts fixed-scale database values with only trailing zeroes beyond unit scale', () => {
    expect(quantityUnits('10.000', 2)).toBe(1000n);
    expect(quantityUnits('1.200', 2)).toBe(120n);
    expect(quantityUnits('3.000', 0)).toBe(3n);
  });

  it('rejects stored values whose extra fractional digits change the quantity', () => {
    expect(() => quantityUnits('1.201', 2)).toThrow('QUANTITY_SCALE_INVALID');
  });

  it('keeps request validation strict at the unit scale', () => {
    expect(() => validateQuantity('10.000', 2)).toThrow('QUANTITY_SCALE_INVALID');
  });

  it('rejects implausible positive quantities at each workflow cap', () => {
    expect(() => assertQuantityCap('1000', 0, 1000)).not.toThrow();
    expect(() => assertQuantityCap('999999', 0, 1000)).toThrow();
    expect(() => assertQuantityCap('1000.001', 3, 1000)).toThrow();
  });
});
