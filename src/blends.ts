export const blendLabels = {
  normal: '표준',
  multiply: '곱하기',
  darken: '어둡게',
  'color-burn': '색상 번',
  screen: '스크린',
  lighten: '밝게',
  'color-dodge': '색상 닷지',
  overlay: '오버레이',
  'soft-light': '소프트 라이트',
  'hard-light': '하드 라이트',
  difference: '차이',
  exclusion: '제외',
  hue: '색조',
  saturation: '채도',
  color: '색상',
  luminosity: '광도',
}
export type BlendMode = keyof typeof blendLabels
export const blendModes = Object.keys(blendLabels) as BlendMode[]
export function mixing(c: { blend?: BlendMode }) {
  return !!c.blend && c.blend !== 'normal'
}
