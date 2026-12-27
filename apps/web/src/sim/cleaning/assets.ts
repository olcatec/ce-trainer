// MANAMEDのCGは別途取り込む。素材がないビルドではゲームを非表示にする。
export const cleaningAssets = import.meta.glob<string>('./models/*.{glb,webp}', {
  eager: true,
  query: '?url&no-inline',
  import: 'default'
})
