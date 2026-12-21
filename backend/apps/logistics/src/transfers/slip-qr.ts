/** QR Model 2 version 1-L, byte mode, fixed mask 0. Slip codes are ASCII, up to 17 bytes.
 * Coordinates include the four-module quiet zone (29 x 29). No credentials are encoded. */
export function slipQrPath(code: string): string {
  if (!/^DC-[0-9]{1,14}$/.test(code)) throw new RangeError('TRANSFER_CODE_FORMAT');
  const bits: number[] = [];
  const append = (value: number, count: number) => {
    for (let n = count - 1; n >= 0; n--) bits.push((value >>> n) & 1);
  };
  append(4, 4);
  append(code.length, 8);
  for (const ch of code) append(ch.charCodeAt(0), 8);
  append(0, 4);
  for (let i = 0; bits.length < 152; i++) append(i % 2 ? 17 : 236, 8);

  // Seven Reed-Solomon parity bytes over GF(256).
  const multiply = (a: number, b: number) => {
    let product = 0;
    while (b) {
      if (b & 1) product ^= a;
      b >>>= 1;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return product;
  };
  let parity = Array<number>(7).fill(0);
  for (let i = 0; i < 152; i += 8) {
    const byte = bits.slice(i, i + 8).reduce((acc, bit) => 2 * acc + bit, 0);
    const lead = byte ^ parity[0]!;
    parity = [127, 122, 154, 164, 11, 68, 117].map((g, j) => (parity[j + 1] || 0) ^ multiply(g, lead));
  }
  for (const byte of parity) append(byte, 8);

  const grid = Array.from({ length: 21 }, () => Array<number>(21).fill(-1));
  for (const [x, y] of [[3, 3], [17, 3], [3, 17]] as const) {
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      if (grid[y + j]?.[x + i] == null) continue;
      const r = Math.max(Math.abs(i), Math.abs(j));
      grid[y + j]![x + i] = Number(r !== 2 && r !== 4);
    }
  }
  for (let i = 8; i <= 12; i++) grid[6]![i] = grid[i]![6] = 1 - i % 2;
  for (let i = 0; i < 15; i++) {
    const bit = (0x77c4 >>> i) & 1;
    if (i < 8) grid[i < 6 ? i : i + 1]![8] = grid[8]![20 - i] = bit;
    else grid[8]![i === 8 ? 7 : 14 - i] = grid[6 + i]![8] = bit;
  }
  grid[13]![8] = 1;
  let index = 0;
  let up = true;
  for (let right = 20; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < 21; row++) {
      const y = up ? 20 - row : row;
      for (const x of [right, right - 1]) {
        if (grid[y]![x] === -1) grid[y]![x] = bits[index++]! ^ Number((x + y) % 2 === 0);
      }
    }
    up = !up;
  }
  return grid.map((row, y) => row.map((bit, x) => bit ? `M${x+4} ${y+4}h1v1h-1z` : '').join('')).join('');
}
