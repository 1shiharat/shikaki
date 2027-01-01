interface Window {
  shikaki: import('../shared/ipc').Bridge
}
declare module '*.txt' {
  const text: string
  export default text
}
declare namespace React {
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined
  }
}
