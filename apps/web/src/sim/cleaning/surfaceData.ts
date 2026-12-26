// 清拭画面でだけ展開する。共通のプロフィールや他のシミュレータには載せない。
export const surfaceSource = import.meta.glob<string>('./models/surfaces.json', {
  eager: true,
  query: '?raw',
  import: 'default'
})['./models/surfaces.json']
