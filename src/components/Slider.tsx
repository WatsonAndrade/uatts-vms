import type { ComponentProps, CSSProperties } from 'react'

type Props = Omit<ComponentProps<'input'>, 'type' | 'style' | 'min' | 'max' | 'value'> & {
  min: number
  max: number
  value: number
}

/** O Chromium não pinta o trecho percorrido sozinho: o CSS usa `--fill`. */
export function Slider({ className = '', ...props }: Props) {
  const range = props.max - props.min || 1
  const style = { '--fill': (props.value - props.min) / range } as CSSProperties
  return <input {...props} type="range" className={`slider ${className}`} style={style} />
}
