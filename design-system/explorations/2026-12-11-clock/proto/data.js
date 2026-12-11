// 状態ごとの見本。値は製品の撮影（screens/scenarios.mjs の play-clock-* と play-live）と揃える
window.__STATES__ = {
  main: { white: { name: '研究用 5本', main: '9:48', byo: '0:30' }, black: { name: '自分', main: '4:13', byo: '0:30', running: true }, turn: 'black' },
  byoyomi: { white: { name: '研究用 5本', main: '0:00', byo: '0:30' }, black: { name: '自分', main: '0:00', byo: '0:23', running: true, inByo: true }, turn: 'black' },
  urgent: { white: { name: '研究用 5本', main: '0:00', byo: '0:30' }, black: { name: '自分', main: '0:00', byo: '0:07', running: true, inByo: true, urgent: true }, turn: 'black' },
  waiting: { white: { name: '研究用 5本', main: null }, black: { name: '自分', main: null }, turn: null },
  long: { white: { name: '研究用 5本', main: '2:00:00', byo: null }, black: { name: '研究会の先手（四段・振り飛車党）', main: '1:28:40', byo: null, running: true }, turn: 'black' },
  elsewhere: { white: { name: '研究用 5本', main: '0:00', byo: '0:30' }, black: { name: '', main: '0:00', byo: '0:08', running: true, inByo: true, urgent: true }, turn: 'black', elsewhere: true },
};
