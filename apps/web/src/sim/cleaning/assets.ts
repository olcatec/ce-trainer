// CGの配布許可が確定するまで、本番ではこのモジュールを空の表に差し替える。
export const cleaningAssets = import.meta.glob<string>('./models/*.{glb,webp}', {
  eager: true,
  query: '?url',
  import: 'default'
})
