export interface GridShape {
  columns: number
  rows: number
}

/** `size` é o lado da grade escolhida: 2 para 2×2, 3 para 3×3. */
export function gridShape(count: number, size: number): GridShape {
  const cameras = Math.max(count, 1)
  const columns = Math.min(Math.ceil(Math.sqrt(cameras)), size)
  return { columns, rows: Math.min(Math.ceil(cameras / columns), size) }
}
