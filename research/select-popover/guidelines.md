# 選択の欄について規格と設計指針が定めていること（一次資料の抜き書き）

- 取った日付: 2026-12-16（全項目この日に取得。以下では日付を省く）
- 対象: WAI-ARIA Authoring Practices Guide（APG）、HTML 仕様・MDN・CSS 仕様・Open UI・ブラウザの公式文書、Apple Human Interface Guidelines（HIG）と AppKit の文書、Microsoft（Fluent 2・WinUI・Windows 7 の UX ガイドライン）、GOV.UK Design System、Nielsen Norman Group（NN/g）、Material Design（M3 と M2）、IBM Carbon
- 取り方: 各ページの本文を取得して読んだ（JavaScript で描くページは、ヘッドレスの Chrome で描いてから読んだ）。引用は取得した本文からの写し。検索結果や要約は事実として使っていない
- 等級
  - `[確定]` 原典の本文で確かめた
  - `[推定]` 状況証拠しかない。何を根拠にしたかを併記する
  - `[判定不能]` 探したが決着しなかった。試した検索語を併記する
- 確信度: 読み取りに解釈が入るものには「確信度 NN」を添えた。付いていないものは原文どおりの事実
- 「記述なし」は、そのページの本文を語で検索して見つからなかったという意味。探した語を併記する

---

## 1. WAI-ARIA Authoring Practices Guide

開いたページ:

- Combobox Pattern https://www.w3.org/WAI/ARIA/apg/patterns/combobox/
- Listbox Pattern https://www.w3.org/WAI/ARIA/apg/patterns/listbox/
- Select-Only Combobox Example https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/

### Q1 枠の中で切れるのを防ぐ

- 記述なし。3ページの本文で overflow / position / viewport / width / height を探したが、一覧の描き方や配置に触れた文は無い `[確定]`

### Q2 開く向き

- 記述なし（同じ3ページで above / below を探した。出てくるのは「下の注を見よ」の意味だけ）`[確定]`

### Q3 一覧の幅

- 記述なし（同上、width で検索）`[確定]`

### Q4 一覧の高さの上限

- 記述なし `[確定]`
- 関連: 選んでいる候補が見えるよう、スクリプトでスクロールさせることを求めている。Select-Only Combobox Example「Accessibility Features」: "When a keyboard event changes the active option in the listbox, the JavaScript scrolls the option referenced by aria-activedescendant into view." 理由として、ブラウザは aria-activedescendant が指す要素の表示を管理しないことと、拡大して使う人に欠かせないことを挙げる `[確定]`

### Q5 開いている間に周りがスクロールしたとき

- 記述なし（scroll で検索。当たるのは一覧の中のスクロールだけ）`[確定]`

### Q6 選択肢がいくつを超えたら形を変えるか

- 形を切り替える数の目安は書いていない。Combobox Pattern は combobox を使う場面を「値が決まった集合から選ぶとき」と「任意の値を許し候補を示すとき」の2つとしか書かない（「About This Pattern」）`[確定]`
- 数が出てくるのはキー操作の推奨だけ。Listbox Pattern「Keyboard Interaction」: Home / End は "Supporting this key is strongly recommended for lists with more than five options."、型打ちは "Type-ahead is recommended for all listboxes, especially those with more than seven options" `[確定]`
- 入力できる combobox では、打った文字で候補を絞ってよいと書く。Combobox Pattern「About This Pattern」: "it may restrict its value to a discrete set of allowed values, in which case typing input serves to filter suggestions presented in the popup." `[確定]`
- 候補の中身について: 同じ語で始まる候補が並ぶと使いにくくなるとして、2つの一覧に分ける例を挙げる。Listbox Pattern「About This Pattern」: "it would be better to have 2 list boxes, one for country and one for city." `[確定]`
- 一覧の部品として listbox のほかに grid・tree・dialog を使ってよい。Combobox Pattern「About This Pattern」: "The popup may be a listbox, grid, tree, or dialog." `[確定]`

### Q7 キー操作とフォーカス

- DOM のフォーカスは欄（combobox）に置いたままにし、支援技術向けのフォーカスだけを一覧の中で動かす。Combobox Pattern「Listbox Popup Keyboard Interaction」の注: "DOM Focus is maintained on the combobox and the assistive technology focus is moved within the listbox using aria-activedescendant" `[確定]`
- 一覧と中の候補は Tab の順番に入れない。「Keyboard Interaction」: "the popup, and the popup descendants are excluded from the page Tab sequence." `[確定]`
- Esc: "Escape: Closes the popup and returns focus to the combobox."（「Listbox Popup Keyboard Interaction」）`[確定]`
- 選ぶだけの欄（select-only）で文字を打ったとき: "If the combobox is not editable, optionally moves focus to a value that starts with the typed characters."（「Combobox Keyboard Interaction」）`[確定]`
- Select-Only Combobox Example のキー表（「Keyboard Support」）`[確定]`
  - 閉じているとき: Alt+↓・Enter・Space で開く（選択は変えない）。Home / End は開いて先頭・末尾へ。文字を打つと開いて一致する候補へ
  - 開いているとき: Enter・Space・Alt+↑ で値を決めて閉じる。Esc は閉じるだけ。Home / End。PageUp / PageDown は "Jumps visual focus up 10 options (or to first option)."
  - 型打ち: "If multiple keys are typed in quick succession, visual focus moves to the first option that matches the full string." 同じ文字を続けて打つと、その文字で始まる候補を順に回る
  - Tab: 値を決めて閉じ、次の要素へ進む。"Note: the native <select> element closes the listbox but does not move focus on tab."
- 一覧の中を動いても値は変えない。Esc で閉じたら元の値を保つ。同ページ「Accessibility Features」: "The current value is retained if the listbox is closed with Escape or if the user collapses the list by clicking the input." `[確定]`
- 型打ちの時間の窓（何ミリ秒以内を続けた打鍵とみなすか）は、Listbox Pattern にも例にも数値が無い（Listbox Pattern で "rapid succession" の周りを読んだ）`[確定]`

---

## 2. HTML 仕様・MDN・CSS 仕様・Open UI・ブラウザ

開いたページ:

- HTML 仕様 4.10.7 The select element https://html.spec.whatwg.org/multipage/form-elements.html
- HTML 仕様 15.5.16 The select element（描画）https://html.spec.whatwg.org/multipage/rendering.html
- HTML 仕様 6.12 The popover attribute https://html.spec.whatwg.org/multipage/popover.html
- CSS Anchor Positioning Module Level 1（Editor's Draft。W3C Working Draft 10 December 2026 と同じ版を指す）https://drafts.csswg.org/css-anchor-position-1/
- MDN: popover https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/popover 、Top layer https://developer.mozilla.org/en-US/docs/Glossary/Top_layer 、Using CSS anchor positioning https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Anchor_positioning/Using 、Fallback options and conditional hiding for overflow https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Anchor_positioning/Try_options_hiding 、Customizable select elements https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Customizable_select 、`<select>` https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/select
- MDN の互換性データ（browser-compat-data）https://bcd.developer.mozilla.org/bcd/api/v0/current/<キー>.json
- Open UI: Customizable Select Element explainer https://open-ui.org/components/customizable-select.explainer/
- Chrome for Developers: The `<select>` element can now be customized with CSS https://developer.chrome.com/blog/a-customizable-select
- WebKit blog: The golden rule of Customizable Select（2026-06-15）https://webkit.org/blog/18117/the-golden-rule-of-customizable-select/
- Safari 26.0 / 27 Release Notes https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes 、…/safari-27-release-notes
- Tauri: Webview Versions https://v2.tauri.app/reference/webview-versions/

### Q1 枠の中で切れるのを防ぐ

- 開いた popover は最上位の層（top layer）に描かれ、親の position や overflow の影響を受けない。MDN popover の冒頭: "When open, popover elements will appear above all other elements in the top layer, and won't be influenced by parent elements' position or overflow styling." `[確定]`
- top layer に入るものに、customizable select の一覧が含まれる。MDN Top layer: "The drop-down picker of a customizable <select> element, once opened." ほかは全画面の要素、`showModal()` で開いた `<dialog>`、`showPopover()` で開いた popover `[確定]`
- customizable select の一覧は popover で、開くと top layer に上がる。MDN Customizable select elements「Styling the drop-down picker」: "The picker is a popover. Therefore, when the picker is opened, its contents (contained within the ::picker(select) pseudo-element) are promoted to the top layer." `[確定]`
- HTML 仕様も、base appearance の一覧の開閉を popover の手順で定める。4.10.7: 開くときは "Run the show popover algorithm given select's select popover"、選んだら "run the hide popover algorithm given select's select popover" `[確定]`
- 一覧とボタンは、指定しなくてもアンカー（位置の基準）として結び付く。MDN Using CSS anchor positioning「Implicit anchor association」: popovertarget や commandfor で popover を開く場合と、`appearance: base-select` の select と一覧の組で、暗黙のアンカーができる `[確定]`
- Chrome の説明では、base-select にすると一覧はブラウザの描画域の外には出ない。Chrome for Developers「Meet appearance: base-select」: "Using base-select loses a number of features and behaviors: The <select> doesn't render outside the browser pane." `[確定]`
- ブラウザの対応（MDN の互換性データ。版は「対応を加えた版」）`[確定]`
  - popover 属性: Chrome 114、Firefox 125、Safari 17
  - `appearance: base-select`（customizable select）: Chrome 135、Safari 27、Firefox は 149 から設定で有効にした場合だけ（`dom.select.customizable_select.enabled` ほか）
  - `position-area`: Chrome 129、Firefox 147、Safari 26
  - `position-try-fallbacks`: Chrome 128（125〜127 は `position-try-options` の名）、Firefox 147、Safari 26
  - `position-try-order`: Chrome 125、Firefox 148、Safari 26
  - `anchor-size()`: Chrome 125、Firefox 147、Safari 26
  - `position-anchor`: 26 から対応があるが、初期値が仕様と違う部分対応で、全面対応は Safari 27（Chrome 151、Firefox 151）。Safari 26 の注: "The initial value is auto instead of normal"
  - `position-visibility`: Safari 26.2。値 `anchor-visible` は Safari 27・Chrome 157
- MDN Customizable select elements のページ冒頭の表示は "Limited availability"（"This feature is not Baseline because it does not work in some of the most widely-used browsers."）。popover のページは "Baseline Widely available" `[確定]`
- Safari の公式の記録 `[確定]`
  - Safari 26.0 Release Notes「CSS > New Features」: "Added support for CSS Anchor Positioning."。対象は macOS 26・Sequoia・Sonoma
  - Safari 27 Release Notes「Forms > New Features」: "Added the customizable <select> element, allowing custom styling with appearance: base-select and custom content with the <selectedcontent> HTML element."。対象は macOS 27・macOS 26・macOS Sequoia（2026-09-14 公開）
  - WebKit blog（2026-06-15）: "Customizable select is coming to Safari 27."
- Tauri の macOS の画面は OS の WebKit を使い、OS の更新と一緒に更新される。Tauri「Webview Versions」macOS の節: "It is considered a core component and is therefore updated with the regular OS updates. This means unsupported macOS versions do not receive WebKit updates." Windows は WebView2（Chromium 系で自分で更新する）`[確定]`
- 同ページの「WebKit Versions in Safari」の表は macOS Sonoma 14.0 / Safari 17.0 までしか載っていない。Safari 26・27 と macOS の版の対応は、このページでは確かめられない（上の Safari Release Notes の「対象の OS」が手掛かり）`[確定]`
- Safari を別に入れた古い macOS（Sequoia など）で、WKWebView も同じ版の WebKit になるか: `[判定不能]`。Tauri の文書は「OS の更新で」としか書かず、Safari Release Notes は Safari の対象 OS しか書かない（探した語: Tauri ページで "Safari" "update"、Release Notes で "WKWebView" "WebKit framework"）

### Q2 開く向き

- HTML 仕様の既定の見た目（UA stylesheet）は、一覧をボタンの下・行の始まり側に揃えて置き、入らなければ上や反対側へ返す。15.5.16「drop-down box with base appearance」の `::picker(select)` `[確定]`
  ```
  position-area: self-block-end span-self-inline-end;
  position-try-order: most-block-size;
  position-try-fallbacks:
    self-block-start span-self-inline-end,
    self-block-end span-self-inline-start,
    self-block-start span-self-inline-start;
  ```
- `position-try-order: most-block-size` の意味。MDN Fallback options「Using position-try-order」: "The browser tests the available position-try-fallbacks to find which one gives the anchor-positioned element the most space in the specified direction." つまり既定では、上下のうち縦の余地が大きい方に開く（確信度 80。UA の値と MDN の説明を合わせた読み）`[確定]`
- `flip-block` の説明。MDN 同ページ「Predefined fallback options」: "if an element positioned 10px above its anchor starts to overflow at the top of the anchor, the flip-block value would flip the positioned element to be 10px below its anchor." どの候補でも入らないときは元の位置で描く（"If it doesn't find one, it renders the positioned element in its originally-defined rendering position"）`[確定]`
- MDN Customizable select elements「Positioning the picker using anchor positioning」: "The browser default styles also define some position-try fallbacks that reposition the picker if it is in danger of overflowing the viewport." `[確定]`
- 選んでいる項目をボタンに重ねる形（macOS の pop-up button の形）は、HTML 仕様の既定の見た目には無い。既定はボタンの外（下か上）に置く `[確定]`（上の UA stylesheet の値による）

### Q3 一覧の幅

- 既定の最小幅はボタンの幅、それより広い候補があれば広がる。15.5.16 の `::picker(select)`: `min-inline-size: anchor-size(self-inline);` `[確定]`（「最小をボタン幅にして、内容で広がる」は値からの読み。確信度 85）
- 閉じたボタンの幅は中身に合わせる。同節の `select`: `field-sizing: content !important;` `[確定]`
- Chrome の説明: "The <select> stops taking the width of the longest <option>."（「Meet appearance: base-select」）`[確定]`
- `anchor-size()` で一覧の幅をボタンに合わせられる。MDN Using CSS anchor positioning「Sizing elements based on anchor size」の例: `width: anchor-size(width);` `[確定]`

### Q4 一覧の高さの上限

- 既定の高さの上限は固定値ではなく、置いた場所で使える高さまで。15.5.16 の `::picker(select)`: `max-block-size: stretch;` と `overflow: auto;` `[確定]`（`stretch` を「アンカーと画面の端の間の余地」と読むのは、position-area で決まる枠に対する値という読み。確信度 75）
- 一覧を描かずに並べる形（list box、size 属性が2以上）の既定の高さは行数で決まる: `block-size: calc(max(24px, 1lh) * attr(size type(<integer>), 4));` `[確定]`
- MDN `<select>` の size 属性: 1 より大きければ "browsers render a scrolling list box that has the specified number of rows visible" `[確定]`

### Q5 開いている間に周りがスクロールしたとき

- アンカーに結んだ要素は、スクロールしてもアンカーに付いていく。MDN Using CSS anchor positioning「anchor() example」: "If you scroll the document up and down, the positioned element maintains its position relative to the anchor element — it is fixed to the anchor element, not the viewport." `[確定]`
- アンカーが見えなくなったら隠す設定がある。CSS Anchor Positioning 6.6「Conditional Hiding」: `position-visibility` の初期値は `anchor-visible`、意味は "If the box has a default anchor box but that anchor box is invisible or clipped by intervening boxes, the box's visibility property computes to force-hidden." `[確定]`
- ただし MDN の解説ページは初期値を古い形で書いている。MDN Fallback options「Conditionally hiding anchor-positioned elements」: "By default, the positioned element is always displayed." 仕様（初期値 anchor-visible）と食い違う。互換性データでは `anchor-visible` の値は Safari 27・Chrome 157 から `[確定]`（どちらが今のブラウザの挙動かは、ブラウザで試していないので `[判定不能]`。探した語: MDN 同ページで "initial"、互換性データで "anchor-visible"）
- スクロールで popover が閉じるという規定は無い。HTML 仕様 6.12.2「Popover light dismiss」は、外側のクリックで閉じることと閉じる要求（Esc など）だけを定める: "clicking outside of a popover whose popover attribute is in the Auto or Hint state will close the popover." popover の節全体で scroll を探して当たったのは、フォーカスを戻すときに画面をスクロールさせないという1か所だけ `[確定]`
- 周りのスクロールを止める（スクロールの固定）についての記述は、上のどのページにも無い（探した語: scroll lock / prevent scroll / overflow hidden）`[確定]`

### Q7 キー操作とフォーカス

- base appearance の select では、候補そのものにフォーカスを移す（APG の aria-activedescendant の形とは違う）。HTML 仕様 4.10.7: "the user agent should allow the user to focus another option ... Run the focusing steps on option." `[確定]`（「APG と違う」は両文書を並べた読み。確信度 85）
- キーの割り当ては実装と環境に任せ、APG を参照する。同節: "Which particular keys of the keyboard cause these actions might differ across implementations and platforms. The ARIA Authoring Practices Guide has good recommendations for this behavior." 例として ↑↓、Home / End、PageUp / PageDown（"focus the first or last option in the viewport of the picker"）を挙げる `[確定]`
- Open UI の explainer「Keyboard Behavior」: Chromium の新しいキー操作は標準では決めていない（"It is not explicitly specified by standards due to requirements from other browsers to have freedom to respect platform conventions"）。Chromium の挙動として、開いているときは Esc で値を変えずに閉じる、Space は型打ちに使う、Enter で決めて閉じる、↑↓ でフォーカスを動かす、←→ は何もしない `[確定]`
- 同 explainer「option::checkmark」: 選択はフォーカスに付いて動かない（"selection doesn't follow focus"）ので、選んでいる項目に印を付ける `[確定]`
- auto の popover は外側のクリックと Esc で閉じる。MDN popover: "auto popovers can be "light dismissed" — this means that you can hide the popover by clicking outside it or pressing the Esc key." `[確定]`

### Q6 選択肢の数

- 記述なし。HTML 仕様 4.10.7、MDN `<select>`・Customizable select elements、Open UI explainer で "number of" / "long list" / "many" / "autocomplete" を探したが、数で形を変える指針は無い `[確定]`
- 関連: Safari 27 Release Notes に "Fixed a performance issue where parsing <select> elements with thousands of <option> children via innerHTML caused O(n²) overhead" がある（選択肢が数千ある select を想定した修正）`[確定]`

---

## 3. Apple（Human Interface Guidelines と AppKit の文書）

開いたページ（現行の HIG は JavaScript で描くので、同じ内容の JSON https://developer.apple.com/tutorials/data/design/human-interface-guidelines/<名前>.json を読んだ）:

- Pop-up buttons https://developer.apple.com/design/human-interface-guidelines/pop-up-buttons
- Pull-down buttons https://developer.apple.com/design/human-interface-guidelines/pull-down-buttons
- Combo boxes https://developer.apple.com/design/human-interface-guidelines/combo-boxes
- Menus https://developer.apple.com/design/human-interface-guidelines/menus
- AppKit: NSPopUpButton、preferredEdge、pullsDown、NSComboBox、numberOfVisibleItems、NSMenu popUp(positioning:at:in:)（https://developer.apple.com/documentation/appkit/…）
- 旧 OS X Human Interface Guidelines（いまは現行 HIG へ転送され読めないので、Internet Archive の 2016-04-10 の写しを読んだ）: Controls with Menus https://web.archive.org/web/20160410090247/https://developer.apple.com/library/mac/documentation/UserExperience/Conceptual/OSXHIGuidelines/ControlswithMenus.html 、Buttons https://web.archive.org/web/20160410091616/https://developer.apple.com/library/mac/documentation/UserExperience/Conceptual/OSXHIGuidelines/ControlsButtons.html 。**現行の指針ではない**

### Q1 枠の中で切れるのを防ぐ

- macOS ではメニューがウィンドウの外へ出る。HIG Menus「visionOS」: "As in macOS, an open menu in a visionOS window can appear outside of the window's boundaries." `[確定]`
- AppKit の NSMenu はウィンドウと無関係に画面の座標で開ける。popUp(positioning:at:in:)「Discussion」: "If view is nil, the location is interpreted in the screen coordinate system. This allows you to pop up a menu disconnected from any window." `[確定]`
- 現行 HIG の Pop-up buttons・Pull-down buttons・Combo boxes は、macOS について "No additional considerations" とし、描く場所を書いていない `[確定]`

### Q2 開く向き

- pop-up のメニューは、選んでいる項目をボタンの真上に重ねて出そうとする。AppKit preferredEdge「Discussion」: "For most pop-up menus, the NSPopUpButton object attempts to show the selected item directly over the button." pull-down は "the default behavior is to position the menu under the button." `[確定]`
- 画面の余地が足りないときにどの辺に出すかを preferredEdge で指定する（"The edge of the button on which to display the menu when screen space is constrained."）`[確定]`
- 現行 HIG の Pop-up buttons・Menus に、開く向きの指針は無い（above / below / position で探した）`[確定]`

### Q3 一覧の幅

- Combo boxes「Best practices」: "Make sure list items aren't wider than the text field. If an item is too wide, the text field might truncate it" `[確定]`
- 旧 OS X HIG「Pop-Up Menu」: "Ensure that all pop-up menus in a stack have the same width."（並べた欄どうしの幅の話）`[確定]`
- pop-up button のメニュー幅とボタン幅の関係は、現行 HIG にも AppKit の上記ページにも無い（width で探した）`[確定]`

### Q4 一覧の高さの上限

- NSComboBox には一度に見せる行数の上限がある。numberOfVisibleItems: "The maximum number of visible items to display in the pop-up list at one time." 既定値は書いていない `[確定]`
- 現行 HIG Menus「Organization」: 利用者が足していく内容のメニューは長くてよく、スクロールしてよい。"People expect such a menu to accommodate all the items they add to it, so a long menu is fine, and scrolling is acceptable." `[確定]`

### Q5 開いている間に周りがスクロールしたとき

- 記述なし（HIG の4ページと AppKit の上記ページで scroll を探した。当たるのは Menus の上の1文だけ）`[確定]`

### Q6 選択肢の数

- 現行 HIG Pop-up buttons「Best practices」: "Pop-up buttons are a space-efficient way to present a wide array of choices." 数の上限は書いていない `[確定]`
- 現行 HIG Menus「Organization」: "Be mindful of menu length. People need more time and attention to read a long menu" 長ければメニューを分けるか submenu を使う。例外は利用者が作る・動的に増える内容（上の Q4）`[確定]`
- 現行 HIG Menus「Submenus」: "if a submenu contains more than about five items, consider creating a new menu." `[確定]`
- 現行 HIG Pull-down buttons: 最低3項目が目安、多すぎると探すのに時間がかかる（"listing a minimum of three items can help the interaction feel worthwhile"）`[確定]`
- 現行 HIG Pop-up buttons: 複数選択や submenu が要るなら pull-down button を使う（"Use a pull-down button instead if you need to: … Include a submenu"）`[確定]`
- 旧 OS X HIG（2016 の写し、現行ではない）「Pop-Up Menu」`[確定]`
  - "Use a pop-up menu to present up to 12 mutually exclusive choices that users don't need to see all the time."
  - "If space is not restricted, use a scrolling list to display more than 12 items."
  - "Avoid using a pop-up menu to display a variable number of items. Because users must open a pop-up menu to see its contents, they should be able to rely on the contents remaining the same."
  - "Avoid adding a submenu to an item in a pop-up menu."
- 旧 OS X HIG「Radio Buttons」: "Consider using a pop-up menu if you need to display more than five items." `[確定]`
- 現行 HIG Combo boxes は打って選ぶ欄を「自由な値を入れられる欄」として説明し、多数の候補から絞る手段としては書いていない（"People can enter a custom value into the field or click the button to choose from a list of predefined values."）`[確定]`

### Q7 キー操作とフォーカス

- 記述なし（現行 HIG の4ページで keyboard / type / focus を探した。Menus にあるのはメニュー項目にキーボードショートカットを表示する話だけ）`[確定]`
- 旧 OS X HIG「Pop-Up Menu」: 開いたメニューの外にポインタを出して離すと、元の値のまま（"If users move the pointer outside the open menu without releasing the mouse button, the current value remains active."）`[確定]`

---

## 4. Microsoft（Fluent 2・WinUI・Windows 7 の UX ガイドライン）

開いたページ:

- Fluent 2 Dropdown（React）https://fluent2.microsoft.design/components/web/react/core/dropdown/usage
- Fluent 2 Combobox（React）https://fluent2.microsoft.design/components/web/react/core/combobox/usage
- Windows アプリ: Combo box and list box https://learn.microsoft.com/en-us/windows/apps/design/controls/combo-box （ページの updated_at は 2026-09-21）
- Windows アプリ: Auto-suggest box https://learn.microsoft.com/en-us/windows/apps/design/controls/auto-suggest-box
- WinUI API: ComboBox https://learn.microsoft.com/en-us/windows/windows-app-sdk/api/winrt/microsoft.ui.xaml.controls.combobox 、ComboBox.MaxDropDownHeight …/microsoft.ui.xaml.controls.combobox.maxdropdownheight
- Windows 7 Drop-down Lists & Combo Boxes（Win32 の UX ガイドライン。古い版だが Microsoft Learn に載っている）https://learn.microsoft.com/en-us/windows/win32/uxguide/ctrl-drop

### Q1 枠の中で切れるのを防ぐ

- Fluent 2 の両ページ「Accessibility > Optimize for screen readers」: `inlinePopup` を true にすると一覧をボタンの直後に描く。"The inlinePopup prop will cause the listbox popup to be rendered immediately after the button in the DOM. Safari doesn't support aria-owns, so this enables iOS VoiceOver swipe navigation" `[確定]`
- ここから、Fluent の既定では一覧をボタンの直後以外（別の場所）に描くと読める `[推定]`（根拠: inlinePopup の説明がそう対比しているだけ。既定の描き先はページに書いていない。確信度 70）
- WinUI ComboBox「Remarks」: XAML Islands では一覧が画面の作業領域に収まるように制限される（"By default, this control is automatically constrained within the work area of its display."）`[確定]`

### Q2 開く向き

- WinUI の Auto-suggest box: "The results list can appear above or below the text entry box."（「Auto-suggest box」冒頭）`[確定]`
- Combo box のページに開く向きの指針は無い（above / below で探した）`[確定]`

### Q3 一覧の幅

- Windows 7 ガイドライン「Recommended sizing and spacing」: "Choose a width appropriate for the longest valid data. Drop-down lists cannot be scrolled horizontally, so users can see only what is visible in the control." 訳される文字には 30%（短い文は最大 200%）を足す `[確定]`
- WinUI Combo box「Examples」: "Although combo boxes expand to support longer string lengths, avoid excessively long strings that are difficult to read." `[確定]`
- Fluent 2 の両ページに一覧の幅の指針は無い `[確定]`

### Q4 一覧の高さの上限

- Windows 7 ガイドライン「Recommended sizing and spacing」: "Because drop-down lists are displayed on demand, their lists should show up to 30 items. Editable list boxes … should show between 3 and 12 items." `[確定]`
- WinUI に上限の設定（MaxDropDownHeight: "Gets or sets the maximum height for a combo box drop-down."）はあるが、既定値はこのページに書いていない `[確定]`
- WinUI Combo box「Examples」: "If the collection in a combo box is long enough, a scroll bar will appear to accommodate it." `[確定]`

### Q5 開いている間に周りがスクロールしたとき

- 記述なし（上の全ページで scroll を探した。当たるのは一覧の中のスクロールだけ）`[確定]`

### Q6 選択肢の数

- WinUI Combo box「Is this the right control?」: "When there are fewer than five items, consider using radio buttons (if only one item can be selected) or check boxes" `[確定]`
- 同「Is a list box the right control?」（常に開いている list box について）: 項目がとても多いなら grid view や list view、まとまりのある長い一覧は semantic zoom。「Recommendations for list boxes」: "The ideal range of items in a list box is 3 to 9." `[確定]`
- WinUI Combo box「Text Search」: 開いていても閉じていても打った文字に合う候補を見せる。"This functionality is especially helpful when navigating a long list." `[確定]`
- Fluent 2 Combobox 冒頭: "Comboboxes work well in situations where the list of options is very long. If the list is not very long or you can't accept free form answers, try a dropdown or a select." 数は書いていない `[確定]`
- Fluent 2 Dropdown 冒頭: 打って絞りたいなら combobox（"If you need to let someone type in the visible field to submit a free form answer, or to filter the list, try a combobox."）`[確定]`
- Windows 7 ガイドライン「Is this the right control?」: "For drop-down lists, the number of items in the list isn't a factor in choosing the control because they scale from thousands of items all the way down to one." `[確定]`
- 同: 大きな一覧から素早く探すなら combo box（Win32 の drop-down list は最後に打った1文字でしか合わせないため）。"Do users need to locate an item rapidly in a large list? (Win32 only) If so, use a combo box because users can select an item by typing its full name." `[確定]`
- 同「Presentation」: "Lists with 12 or more items should be sorted alphabetically to make items easier to find." `[確定]`

### Q7 キー操作とフォーカス

- WinUI Combo box「SelectionChanged and keyboard navigation」: 開いた一覧を矢印キーで動いても選択は変わらず、クリック・タップ・Enter で決めて閉じる（"Selection doesn't change when the user navigates the open combo box list with the keyboard arrow keys."）`[確定]`
- WinUI「Text Search」: 型打ちは大文字小文字を区別しない（"The text search is not case-sensitive."）`[確定]`
- Fluent 2 の両ページ「The text prop」: 複雑な中身の候補には text を付け、1文字か続けた文字で候補へ飛べるようにする（"people can navigate dropdown options by typing a letter or string of letters to find matching options"）`[確定]`
- Fluent 2 Combobox「Selecting with the Spacebar」: 候補に空白を含むなら Space は絞り込みの文字として扱う `[確定]`
- Fluent 2 の複数選択の一覧は、外側のクリックか Esc で閉じる（両ページ「Multi-select」）`[確定]`

---

## 5. GOV.UK Design System

開いたページ:

- Select https://design-system.service.gov.uk/components/select/
- accessible-autocomplete（GOV.UK Design System の担当が保守する単体の部品）https://github.com/alphagov/accessible-autocomplete
- Design System に Autocomplete の部品ページは無い（Select ページの関連部品の一覧と検索から見つからなかった。探した語: autocomplete、combobox）。なお GitHub の backlog の Issue #30 を開いたが、中身はモーダルの話で無関係だった `[確定]`

### Q1〜Q5

- 記述なし（Select ページで position / overflow / width / height / above / below を探した）。Select は OS 標準の `<select>` を使う前提で、一覧の描き方には触れない `[確定]`
- 研究で見つかった困りごととして、一覧を下へスクロールできることが分からない利用者を挙げる。「Research on this component > Known issues and gaps」: "not understood that they can scroll down to see more items, or how to"。ほかに "been unable to close the select"、"tried to type into the select"、"confused focused items with selected items" `[確定]`

### Q6 選択肢の数

- Select「When to use this component」: "The select component should only be used as a last resort in public-facing services because research shows that some users find selects very difficult to use." `[確定]`
- 同「When not to use this component」: 長い一覧から選ぶ部品だが、まず質問を重ねて選択肢を減らし、radios などを使えないか考える（"try asking users questions which will allow you to present them with fewer options."）。数の目安は無い `[確定]`
- accessible-autocomplete「Progressive enhancement」: "If your autocomplete is meant to select from a small list of options (a few hundred), we strongly suggest that you render a <select> menu on the server, and use progressive enhancement." つまり数百件までの一覧を「小さい一覧」と呼び、select を autocomplete に置き換える形を勧める `[確定]`（「小さい一覧＝数百」は原文の括弧書きのまま。上限としての数字ではない）
- 同 README: Design System の担当は最小限の保守しかできない（"we're only able to put in minimal work to support it."）`[確定]`

### Q7 キー操作とフォーカス

- 記述なし（Select ページで keyboard / focus を探した。当たるのは上の「focused と selected を取り違える」という研究結果だけ）`[確定]`

---

## 6. Nielsen Norman Group

開いたページ:

- Dropdowns: Design Guidelines（Angie Li、2017-06-11）https://www.nngroup.com/articles/drop-down-menus/ （旧 URL https://www.nngroup.com/articles/drop-down-menus-use-sparingly/ も同じページへ）
- Listboxes vs. Dropdown Lists（Anna Kaley、2020-04-12）https://www.nngroup.com/articles/listbox-dropdown/
- combobox を扱う NN/g の記事は見つからなかった `[判定不能]`（試した検索語: "nngroup.com combobox OR "combo box" OR "dropdown" long list type filter articles"。結果に nngroup.com の記事が出なかった）

### Q1 枠の中で切れるのを防ぐ

- 記述なし（2本で overflow / clip / window / position を探した）`[確定]`

### Q2 開く向き

- 記述なし（above / below で探した。当たるのは「選んだ項目を一覧の上に token で示す」話だけ）`[確定]`

### Q3 一覧の幅

- 一覧は広く短い方が操作が速い（steering law）。Listboxes vs. Dropdown Lists「Listboxes and Dropdown Lists in Use」: "limiting the number of items contained in scrollable listboxes and dropdowns, and ensuring they're designed to be as wide and as short as possible will help users review and navigate with speed and ease." `[確定]`

### Q4 一覧の高さの上限

- 長くスクロールの要る一覧は全体を一目で見られず、マウスを外へ出さないよう気を遣わせる。Dropdowns: Design Guidelines: "Very long dropdowns that require scrolling make it impossible for users to see all their choices in one glance." `[確定]`
- 長く細い一覧ではポインタが外れて閉じ、選び直しになる。Listboxes vs. Dropdown Lists: "When dropdown lists grow too long and narrow, the user is more likely to accidentally move their cursor outside of the bounded area, which will close the dropdown" `[確定]`
- 固定の高さの数値は無い `[確定]`

### Q5 開いている間に周りがスクロールしたとき

- 記述なし `[確定]`

### Q6 選択肢の数

- Listboxes vs. Dropdown Lists「Choosing Between a Listbox and a Dropdown List」の表 `[確定]`
  - 5 個以下: dropdown も listbox も ✗。radio buttons（単一選択）か checkbox を使う
  - 5〜15 個: dropdown ✓、listbox ✓（画面が狭ければ dropdown）
  - 15 個超: dropdown ✗。listbox は "Make all or most of the options initially visible in the listbox. Don't use a listbox if it forces users to scroll excessively." 別の部品の欄: "If screen space is limited and users are likely to know the exact value, let them type it in a form field."
- 同記事本文: "it's better to use a listbox or dropdown list when there are 5 or more items from which users can choose." `[確定]`
- Dropdowns: Design Guidelines: 項目が多ければ別の見せ方を考える。"Resist the temptation to include many items whenever possible. If you have many items, consider alternative ways of presenting them — such as HTML lists of traditional links or mega menus" `[確定]`
- 同: 打つ方が速い場面では dropdown を避ける（州や国の一覧の例）。"Avoid dropdown boxes when typing may be faster." `[確定]`
- 同: 選択肢が出たり消えたりする連動した一覧を避ける（"Avoid interacting menus, wherein the options in one menu change when users select something in another menu on the same page."）`[確定]`

### Q7 キー操作とフォーカス

- Dropdowns: Design Guidelines: "In a dropdown box, users should be able to type a letter and quickly navigate to options starting with that letter." `[確定]`
- フォーカスの置き場所と Esc は記述なし `[確定]`

---

## 7. Material Design（M3 と M2）と IBM Carbon

開いたページ（Material はヘッドレスの Chrome で描いてから読んだ）:

- M3 Menus: Guidelines https://m3.material.io/components/menus/guidelines 、Specs https://m3.material.io/components/menus/specs 、Accessibility https://m3.material.io/components/menus/accessibility
- M2 Menus（Exposed dropdown menu を含む。M2 は旧版）https://m2.material.io/components/menus
- M3 には独立した「exposed dropdown menu」のページは無く、Menus の用途に "Text field dropdown menus" と "Select menus" として入っている（M3 Menus「Usage」）`[確定]`
- Carbon Dropdown: Usage https://carbondesignsystem.com/components/dropdown/usage/ （"Last updated Sep 30, 2026"）、Accessibility https://carbondesignsystem.com/components/dropdown/accessibility/
- Carbon の Combo box は Dropdown の Usage ページの中の節として書かれている（https://carbondesignsystem.com/components/combo-box/usage/ は本文が取れなかった）`[確定]`

### Q1 枠の中で切れるのを防ぐ

- M3 Menus「Opening menus」の図の説明: "Menus appear in front of all other UI elements" `[確定]`
- M2 Menus「Placement」: "Menus appear in front of all other permanent UI elements." `[確定]`
- Carbon Dropdown「When to use」: "Dropdowns can be used in forms on full pages, in modals, or on side panels." モーダルの中で切れないようにする方法は書いていない `[確定]`
- M3「Placement」: "A menu is positioned relative to the window edge."（位置の基準はウィンドウの端）`[確定]`

### Q2 開く向き

- M3「Placement」: "It typically appears below, next to, or in front of the element that generates it. If a menu is in a position to be cut off, it should automatically reposition to appear to the left, right, or above the element that generates it." `[確定]`
- M3「Behavior > Appearing」: "If opened at the top of the screen, it expands downwards to avoid being cropped." `[確定]`
- M2「Exposed dropdown menu > Placement」: "An exposed dropdown menu is positioned below the element that generates the dropdown." 一方 M2 の一般の Menus は "in front of"（要素の前に重ねる）も挙げる `[確定]`
- Carbon「Universal behaviors > Direction」: "A dropdown can open up or down depending on its position on the screen. … By default, our dropdowns open downward." `[確定]`

### Q3 一覧の幅

- M3 Specs「Baseline menu padding and size measurements」: Container width "112dp min, 280dp max" `[確定]`（これは menus 全般の値で、select menu をボタン幅に合わせるかは書いていない）
- Carbon「Width」: "There is no minimum or maximum width for a dropdown. The width can be customized appropriately for its context." `[確定]`（欄の幅か一覧の幅かは書き分けていない。欄の幅と読むのが自然。確信度 60）
- Carbon「Overflow content」: 1行に収まらない候補は省略記号で切り、ツールチップで全文を出す `[確定]`

### Q4 一覧の高さの上限

- M2 Menus「Height」: "The maximum height of a menu should be at least one row less than the height of the app's UI." 例では行の高さ 32dp を、メニューと画面下端の間にも空ける `[確定]`
- M3「Behavior > Scrolling」: "Menus can scroll when all menu items can't display at once. In this state, menus show a persistent scrollbar." 高さの数値は無い `[確定]`
- Carbon「Scrolling behavior」: "We recommend starting a scroll at the sixth option in the menu list, but this may vary based on your specific use case." 最後に見える候補を半分だけ見せて続きがあると示す（"showing 50% of the last option's container height"）`[確定]`

### Q5 開いている間に周りがスクロールしたとき

- 記述なし（M3 の3ページ、M2、Carbon の2ページで scroll を探した。当たるのは一覧の中のスクロールだけ）`[確定]`

### Q6 選択肢の数

- M3「Behavior > Searching and filtering」: 文字欄と組にして打って絞る形（combo box / autocomplete）を示す。"A menu can be paired with a text field to help people choose the right option. This pattern is also known as a combo box or autocomplete." 数の目安は無い `[確定]`
- Carbon「When not to use > Limited options」: "It is best practice not to use a dropdown if there are two options to choose from. In this case, use a radio button group instead." `[確定]`
- Carbon「Combo box」: "Use a combo box when the user needs to select one option, but the list of options may be very long or not predefined." 数の目安は無い `[確定]`
- Carbon「Filtering」（複数選択の dropdown）: "Use filtering to narrow down a long list of options to find the option you want to select." `[確定]`
- Carbon「Form-based or mobile platform」: フォーム中心やモバイルなら OS 標準の select を考える `[確定]`
- Carbon「Option text」: 候補は五十音（アルファベット）順を勧める（"We recommend presenting the options in alphabetical order."）`[確定]`

### Q7 キー操作とフォーカス

- M3 Accessibility「Focus」: 開いたら最初の項目にフォーカスを置く（"When a menu opens, focus should be placed on the first menu item."）閉じ方は項目を選ぶ・Esc・外側を押す・戻る `[確定]`
- M3 Accessibility「Keyboard navigation」: Letters は "Focus moves to the next menu item starting with letter"。Esc は閉じる。↑↓ で移動 `[確定]`
- Carbon Accessibility: 既定の dropdown は Enter・Space・↓ で開く。既に選んでいる項目があるか ↓ で開いたときは、選んでいる項目か先頭にフォーカスを移す。Space・Enter で決めて閉じる。"Pressing Esc or Tab closes a dropdown without changing the selected option." `[確定]`
- Carbon Accessibility の dropdown（打てない方）で型打ちの記述は無い（type / letter / character で探した。当たるのは combo box の絞り込みだけ）`[確定]`
- Carbon の combo box: 打つと一覧が開き、合う候補だけに絞る。Space は絞り込みの文字になるので選択に使えない `[確定]`

---

## Q6 の数の目安（対象ごと）

| 対象 | 数の目安と、超えたときの代わり |
| --- | --- |
| APG | 形を切り替える数は無い。キー操作だけ: 5 個超で Home / End を強く推奨（strongly recommended）、型打ちは全ての一覧に推奨し、7 個超では特に（recommended） |
| HTML 仕様・MDN・Open UI | 数の目安は無い |
| Apple | 現行 HIG は数無し（長いメニューは分けるか submenu。利用者が増やす中身なら長くてよい）。旧 OS X HIG（2016、現行ではない）: pop-up は 12 個まで、12 個超は（場所があれば）スクロールする一覧。5 個超なら radio より pop-up。数が変わる中身には pop-up を避ける |
| Microsoft | WinUI: 5 個未満は radio / checkbox、常に開いた list box は 3〜9 個が理想、とても多ければ list view・grid view。Fluent 2: 「とても長い」なら combobox（数無し）。Windows 7: 項目数は選ぶ基準にならない（1 から数千まで）、一覧は 30 個まで見せる、12 個以上は名前順、大きな一覧から素早く探すなら combo box |
| GOV.UK | select 自体を最後の手段とする（数無し）。accessible-autocomplete は数百件を「小さい一覧」と呼び、select を autocomplete に強化する形を勧める |
| NN/g | 5 個以下は radio / checkbox、5〜15 個は dropdown か listbox、15 個超は dropdown を ✗ とし、値を知っていれば打たせる |
| Material / Carbon | M3: 数無し（打って絞る形を示す）。Carbon: 2 個なら radio、6 個目からスクロール、とても長いか決まっていなければ combo box（数無し） |
