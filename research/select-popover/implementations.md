# React の部品ライブラリは「選択の欄」の一覧をどう描いているか

取った日付: 2026-12-16。ソースは `gh api repos/<o>/<r>/contents/<path>?ref=<SHA>` で読み、公式文書は文書の元ファイル（リポジトリ内の `.mdx` / `.md`）を同じ SHA で読んだ。元ファイルが公開されていないもの（Headless UI）だけ、公開ページを取得して節の文を抜き出した。

## 対象と版

| 対象 | リポジトリ | 読んだコミット | ライセンス |
| --- | --- | --- | --- |
| Radix UI Primitives | radix-ui/primitives（文書は radix-ui/website） | `fd4aefc097cf1b2194cbe5743cd7f73a0560cd45`（文書 `402e749613ab2e7ab7139c65b0029842b0360f07`） | MIT |
| React Aria（Adobe） | adobe/react-spectrum | `bf802534e866efc78b0b09c77723c3fe6e5f4052` | Apache-2.0 |
| Floating UI | floating-ui/floating-ui（master） | `c3042f1f37d96dfadff1d8894daa31e120d89ed4` | MIT |
| Popper.js v2（MUI が内部で使う） | floating-ui/floating-ui（v2.x ブランチ） | `92195083958c9496988ed4526b82b75b7256b5a4` | MIT |
| Headless UI | tailwindlabs/headlessui | `eea57cf46fd6767ed1059012f7073b88eb159fba` | MIT |
| MUI（Material UI） | mui/material-ui（master） | `fc88275f4206dc30bae7555552dfec4376e4398f` | MIT |
| Base UI | mui/base-ui（master） | `f4b2a21c6fd872ac9577b124934d8bd27ea7894c` | MIT |

## 等級の意味

- `[確定]` ソースか公式文書で確かめた。後ろに読んだ箇所を書く
- `[推定]` 状況証拠のみ。何をもって推定したかと確信度（0〜100）を併記する
- `[判定不能]` 探したが決着しなかった。試した検索語を併記する

ファイルの行番号は上の SHA の時点のもの。

---

## 1. Radix UI Primitives — Select

読んだファイル（radix-ui/primitives `fd4aefc0…`）:
`packages/react/select/src/select.tsx`（2097行）、`packages/react/popper/src/popper.tsx`、`packages/react/portal/src/portal.tsx`、`packages/react/dismissable-layer/src/dismissable-layer.tsx`、`packages/react/focus-scope/src/focus-scope.tsx`。
文書: radix-ui/website `402e7496…` の `data/primitives/docs/components/select.mdx`（公開ページは https://www.radix-ui.com/primitives/docs/components/select ）。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` 一覧（`Select.Content`）を body へ出すのは別の部品 `Select.Portal` で、使うかどうかは利用者が組む。文書の Anatomy の例は `Select.Portal` で `Select.Content` を包んでいる。文書「Portal」節: 「When used, portals the content part into the `body`.」、`container` の既定は `document.body`（select.mdx 278–300行）。portal の実体は `ReactDOM.createPortal(..., container)` で、`container` が無ければ `globalThis.document.body`（portal.tsx 40–49行）
- `[確定]` 既定の `position="item-aligned"` では、一覧の外側の div を `position: 'fixed'` にして、`left`/`right`・`top`/`bottom`・`height` を `window.innerWidth` / `window.innerHeight` から計算して直接書き込む（select.tsx 1005–1147行の `position()`、1178–1186行の `position: 'fixed'`）
- `[確定]` `position="popper"` では Floating UI の `useFloating` を `strategy: 'fixed'` で呼ぶ。ソースのコメントは「default to `fixed` strategy so users don't have to pick and we also avoid focus scroll issues」（popper.tsx 272–275行）
- `[推定]` `Select.Portal` を使わない場合も、どちらのモードも `position: fixed` なので、祖先の `overflow: auto` では切れない。ただし祖先に `transform` / `filter` など fixed の包含ブロックを作るものがあれば切れる。根拠は上の fixed の指定と、CSS の包含ブロックの規則。確信度 75
- `[確定]` 開いている間、一覧以外を支援技術から隠す（`hideOthers(new Set([content]), ownerDocument.body)`、select.tsx 716–722行）
- `[確定]` 一覧は `FocusScope trapped={context.open}` でフォーカスを一覧の中に閉じ込める（select.tsx 899–911行）。FocusScope は全体で1本のスタックを持ち、新しいスコープが積まれると、その時点で一番上にあったスコープを `pause()` する。外れたら下のスコープを `resume()` する（focus-scope.tsx 480–505行の `createFocusScopesStack`）。止まったスコープは focusin / focusout で引き戻さない（focus-scope.tsx 119行・132行 `if (focusScope.paused || !container) return`）
- `[確定]` 外側を押したときの判定は `DismissableLayer`。`disableOutsidePointerEvents` を付けており（select.tsx 913–922行）、開いている間は `body.style.pointerEvents = 'none'` にする（dismissable-layer.tsx 197–200行）。押した点が一覧の内側かどうかは、DOM の包含ではなく React の木で決める。一覧の要素に付けた `onPointerDownCapture` が `isPointerInsideReactTreeRef` を立て、それが立っていない pointerdown を外側として扱う（dismissable-layer.tsx 257–260行、350行、400行、540行）。そのため、portal 先が DOM 上の別の場所でも、React の子孫は内側として扱われる
- `[確定]` 一覧のフォーカスが外へ出ても閉じない。Select は `onFocusOutside={(event) => event.preventDefault()}` を渡している（select.tsx 918–920行。コメント「When focus is trapped, a focusout event may still happen.」）
- `[推定]` 自前のモーダル（Radix の FocusScope / DismissableLayer を使っていないもの）の中で `Select.Portal` を使うと、一覧は body 直下へ出る。そのとき「`card.contains(event.target)` で外を判定し、focusout で引き戻す」自前の仕組みからは、一覧が外側に見える。避ける口として `Select.Portal` の `container` にカードの中の要素を渡すか、`Select.Portal` を使わない方法がある。根拠は portal.tsx の `container` の扱いと、上の FocusScope のスタックが Radix の部品どうしでしか共有されないこと。確信度 75

### Q2 開く向き

- `[確定]` `position` の既定は `"item-aligned"`。文書: 「`item-aligned` is the default and behaves similarly to a native MacOS menu by positioning content relative to the active item. `popper` positions content in the same way as our other primitives」（select.mdx 372–385行、節「Content」）。ソースも `position = Position.ItemAligned`（select.tsx 682行）
- `[確定]` item-aligned の計算: 選ばれている項目の文字の位置をトリガーの値の文字（`valueNode`）の位置に横で合わせ、縦は選ばれている項目の中心をトリガーの中心に合わせる。画面の上にはみ出すなら上端を `top: 0` に固定し、`viewport.scrollTop` で選ばれている項目をトリガーの位置に寄せる（select.tsx 1015–1127行）。画面の端との余白は `CONTENT_MARGIN = 10`（613行）
- `[確定]` `position="popper"` のとき、Select は `align` の既定を `'start'`、`collisionPadding` の既定を `CONTENT_MARGIN`（10）に置き換える（select.tsx 1214–1222行）。Popper 側の既定は `side = 'bottom'`、`avoidCollisions = true`、`sticky = 'partial'`（popper.tsx 222–233行）。`avoidCollisions` のとき `shift` と `flip` を入れる（popper.tsx 285–298行）
- `[確定]` item-aligned のときは `side`・`align` などの Popper の props を黙って捨てる（select.tsx 864–880行。コメント「Silently ignore props that are not supported by `SelectItemAlignedPosition`」）

### Q3 一覧の幅

- `[確定]` item-aligned では、外側の div に `minWidth` を書き込む。トリガーの幅に、値の文字と項目の文字の位置を合わせた分のずれを足した値（select.tsx 1022–1041行の `minContentWidth = triggerRect.width + leftDelta`）
- `[確定]` popper では CSS 変数を出すだけで、幅は利用者が決める。変数は `--radix-select-trigger-width`、`--radix-select-trigger-height`、`--radix-select-content-available-width`、`--radix-select-content-available-height`、`--radix-select-content-transform-origin`（select.tsx 1236–1243行）。文書の例は `width: var(--radix-select-trigger-width); max-height: var(--radix-select-content-available-height);`（select.mdx 921–955行、節「Constrain the content size」）。文書はこれらの変数を「Only present when `position="popper"`」と書いている（select.mdx 541–581行）

### Q4 一覧の高さの上限

- `[確定]` item-aligned: `maxHeight = window.innerHeight - CONTENT_MARGIN * 2`、`minHeight = min(選ばれている項目の高さ × 5, 中身全体の高さ)`（select.tsx 1063行、1083行、1125–1127行）。中の viewport は `overflowY: 'auto'`（1295–1306行）。viewport をスクロールすると、利用できる高さまで外側の高さを伸ばす（1310–1334行の `onScroll`）
- `[確定]` popper: Floating UI の `size` middleware で利用できる高さを測り、`--radix-popper-available-height` に書く（popper.tsx 299–306行）。Select ではこれを `--radix-select-content-available-height` として出す（上記）。`max-height` に当てるのは利用者

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` 一覧の外側を `RemoveScroll`（npm の `react-remove-scroll`）で包む（select.tsx 24行、898行 `<RemoveScroll as={Slot} allowPinchZoom>`）
- `[推定]` これで一覧の外のスクロール（ページも、モーダルの本体のような途中の要素も）を止める。根拠は `react-remove-scroll` の目的（一覧以外のスクロールを止める）。今回そのソースは読んでいない。確信度 80
- `[確定]` ウィンドウの `blur` と `resize` で閉じる（select.tsx 803–811行）
- `[確定]` popper モードでは Floating UI の `autoUpdate` を `whileElementsMounted` で付ける（popper.tsx 276–281行）。`updatePositionStrategy` の既定は `'optimized'`（233行）で、`'always'` のときだけ毎フレーム更新する

### Q6 選択肢が多いとき

- `[確定]` 型打ちで飛ぶ。1文字ずつ足した文字列で次の項目を探し、最後の入力から1秒で文字列を空に戻す（select.tsx 1962–1995行 `useTypeaheadSearch`、813–825行）。閉じたトリガーの上でも型打ちを受ける（349行）
- `[確定]` 一覧の上下に `ScrollUpButton` / `ScrollDownButton` を置ける（文書 select.mdx 737–785行）
- `[判定不能]` 仮想化の仕組みや、多いときに Combobox を勧める記述は見つからなかった。探した場所: select.tsx と select.mdx。検索語: `virtual`、`Combobox`

### Q7 開いたときのフォーカスと Esc

- `[確定]` 開いて位置が決まったら、選ばれている項目にフォーカスする。無ければ一覧そのもの（select.tsx 744–760行の `focusSelectedItem = focusFirst([selectedItem, content])`）。FocusScope の自動フォーカスは止めている（903–906行）
- `[確定]` 閉じたらトリガーへフォーカスを戻す（select.tsx 907–910行 `context.trigger?.focus({ preventScroll: true })`）
- `[確定]` 文書のキー操作表: 「Esc — Closes the select and moves focus to `Select.Trigger`.」（select.mdx 1224–1280行、節「Keyboard Interactions」）
- `[確定]` Esc は document の keydown をキャプチャ相で聞き、層のスタックで一番上の層だけが聞く（dismissable-layer.tsx 186–193行 `if (!isHighestLayer) return;`）。閉じるときに `event.preventDefault()` を呼ぶが `stopPropagation()` は呼ばない（165–184行）
- `[推定]` 自前のモーダルが document / window で Esc を聞いている場合、Radix の Select が閉じた同じ Esc でモーダルも閉じる。避けるにはモーダル側で `event.defaultPrevented` を見る必要がある。根拠は上の `preventDefault` だけで伝播を止めない実装。確信度 75
- `[確定]` 一覧の中で Tab を押しても動かさない（select.tsx 945行 `if (event.key === 'Tab') event.preventDefault();`）

---

## 2. React Aria（Adobe）— Select / Popover / ComboBox と `useOverlayPosition`

読んだファイル（adobe/react-spectrum `bf802534…`）:
`packages/react-aria-components/src/Select.tsx`、`Popover.tsx`、`ComboBox.tsx`、`packages/react-aria/src/overlays/{Overlay.tsx, usePopover.ts, useOverlay.ts, useOverlayPosition.ts, calculatePosition.ts, useCloseOnScroll.ts, usePreventScroll.ts}`、`packages/react-aria/src/select/useSelect.ts`、`packages/react-aria/src/selection/useSelectableCollection.ts`、`packages/react-aria/src/focus/FocusScope.tsx`、`packages/react-aria/src/interactions/{useKeyboard.ts, createEventHandler.ts}`。
文書: `packages/dev/s2-docs/pages/react-aria/{Select.mdx, Popover.mdx, ListBox.mdx, Virtualizer.mdx}`（公開ページは https://react-spectrum.adobe.com/react-aria/Select.html など）。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` Popover は必ず portal で描く。`Overlay` は `ReactDOM.createPortal(contents, portalContainer)` で、`portalContainer` の既定は `document.body`（Overlay.tsx 75–106行）。RAC の Popover は `UNSTABLE_portalContainer` で描く先を変えられる（Popover.tsx 114行、391–395行）
- `[確定]` 位置の style は `position: 'absolute'`（計算前は `'fixed'` で `top: 0; left: 0`）、`zIndex: 100000`（useOverlayPosition.ts 398–407行）。座標は `calculatePosition` が、portal 先のコンテナと境界要素（既定 `document.body`、191行）からの相対で出す
- `[確定]` Select の Popover は「modal」（`isNonModal` を渡していない。Select.tsx 254–263行）。modal の Popover では次が起きる:
  - 画面全体を覆う透明の underlay を描く: `<div ... style={{position: 'fixed', inset: 0}} />`（Popover.tsx 397–399行）
  - 外側を支援技術から隠す: `ariaHideOutside([...], {shouldUseInert: true})`（usePopover.ts 132–140行）
  - フォーカスを Popover の中に閉じ込める: `shouldContainFocus={isDialog ...}` を `FocusScope contain` へ渡す（Popover.tsx 391–395行、Overlay.tsx 90–96行）。modal のときは role=dialog として扱う（Popover.tsx 294–304行）
- `[確定]` FocusScope は React の木に沿ったスコープの木（`focusScopeTree`）を持ち、親を React の文脈から決める（FocusScope.tsx 110–135行）。外側のスコープの閉じ込めは、フォーカスが「子のスコープ」に入った場合は引き戻さない（FocusScope.tsx 420–470行の `isElementInChildScope`）。portal で DOM 上は外にあっても、React の子なら内側として扱う
- `[確定]` 外側を押したときの閉じ方: `useOverlay` は開いている overlay を配列 `visibleOverlays` に積み、一番上のものだけを閉じる。コメント「Only the top-most overlay will close at once.」（useOverlay.ts 57–110行）
- `[推定]` 自前のモーダル（React Aria の FocusScope を使っていないもの）の中に置くと、一覧は body 直下に出るので、`card.contains(target)` の判定とフォーカスの引き戻しからは外に見える。避ける口は `UNSTABLE_portalContainer`。根拠は Overlay.tsx の portal 先の既定と、スコープの木が React Aria の FocusScope どうしでしか共有されないこと。確信度 75

### Q2 開く向き

- `[確定]` Select は Popover に `placement: 'bottom start'` を渡す（Select.tsx 260行）。RAC Popover の `offset` の既定は 8（Popover.tsx 263行）
- `[確定]` `useOverlayPosition` の既定: `placement = 'bottom'`、`containerPadding = 12`、`shouldFlip = true`、`offset = 0`、`crossOffset = 0`、`boundaryElement = document.body`（useOverlayPosition.ts 186–197行）
- `[確定]` 反転の条件: 一覧の大きさが今の向きで使える空きより大きく、反対向きの空きのほうが大きいときだけ反転する（calculatePosition.ts 471–505行。コメント「If the available space for the flipped position is greater than the original available space, flip.」）
- `[確定]` 選んだ項目をトリガーに重ねる置き方（item-aligned）は無い。Select は常に `placement` で置く（Select.tsx 254–263行）

### Q3 一覧の幅

- `[確定]` Popover に CSS 変数 `--trigger-width` を書く。トリガーの `getBoundingClientRect().width` を測り、ResizeObserver で追う（Popover.tsx 331–354行）。文書: 「`--trigger-width`: The width of the popover trigger element.」（Popover.mdx 198–207行、節「API > Popover」）
- `[推定]` 一覧の幅をトリガーに揃えるのは利用者の CSS（`width: var(--trigger-width)` など）。根拠はソースが変数を書くだけで `width` を指定していないこと。確信度 85

### Q4 一覧の高さの上限

- `[確定]` `maxHeight` を指定しないと、計算前に一覧の `maxHeight` を `visualViewport.height`（無ければ `window.innerHeight`）にして測り（useOverlayPosition.ts 274–278行）、計算後に `calculatePosition` の出した `maxHeight` を書く（310行）。prop の説明: 「By default, it will take all space up to the current viewport height.」（136–139行）
- `[確定]` 高さの上限は、選んだ向きで使える空き（境界と `containerPadding` を引いたもの）から出す（calculatePosition.ts 326–385行 `getMaxHeight`）

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` modal の Popover（Select の既定）は `usePreventScroll` でページのスクロールを止める（usePopover.ts 128–130行 `isDisabled: isNonModal || !state.isOpen`）。止め方はルート要素に `overflow: hidden` を付け、スクロールバーの幅だけ余白を足す（usePreventScroll.ts 40–80行。コメント「Prevents scrolling on the document body on mount」）。iOS の WebKit は別の方法（`preventScrollMobileWebKit`）
- `[推定]` モーダルの本体のような途中のスクロール要素は `usePreventScroll` の対象外。ただし透明の underlay（`position: fixed; inset: 0`）が上に被さるので、ホイールは underlay に当たり、途中の要素には届かない。根拠は usePreventScroll がルート要素だけを触ることと、underlay の style。確信度 70
- `[確定]` 非 modal の Popover（ComboBox が該当。ComboBox.tsx 336–339行 `isNonModal: true`）では、トリガーを含むスクロール要素がスクロールしたら閉じる（useOverlayPosition.ts 386–393行 `useCloseOnScroll`、useCloseOnScroll.ts 30–66行。コメント「When scrolling a parent scrollable region of the trigger (other than the body), we hide the popover.」）。input / textarea 自身のスクロールは無視する
- `[確定]` ウィンドウの resize、一覧とトリガーの大きさの変化（ResizeObserver）、visualViewport の resize で位置を計算し直す（useOverlayPosition.ts 331–383行）

### Q6 選択肢が多いとき

- `[確定]` 閉じたトリガーの上で型打ちすると、その項目を選ぶ（useSelect.ts 176–194行 `useTypeSelect` → `state.setSelectedKey(key)`。複数選択では無効）。開いた一覧の中でも、`disallowTypeAhead` が false（既定）なら型打ちで飛ぶ（useSelectableCollection.ts 105行、162行、739–746行）
- `[確定]` Select は ListBox を中に使い、ListBox の機能（非同期読み込みなど）を使える。文書: 「`Select` reuses the `ListBox` component ... It supports ListBox features such as static and dynamic collections, sections, disabled items, links, text slots, asynchronous loading, etc.」（Select.mdx 52–55行、節「Content」）
- `[確定]` Select の中に Autocomplete と SearchField を兄弟として置き、項目を絞り込む例が文書にある（Select.mdx 105行〜、節「Content > Autocomplete」）
- `[確定]` 仮想化は `Virtualizer` 部品で行い、文書の最初の例は 5000 件の ListBox（Virtualizer.mdx 10–30行）
- `[判定不能]` Select の中の ListBox に Virtualizer を組み合わせることを、文書が明示しているかは確かめられなかった。探した場所: Select.mdx、Virtualizer.mdx。検索語: `Select`、`ComboBox`、`support`

### Q7 開いたときのフォーカスと Esc

- `[確定]` 一覧（ListBox）に `autoFocus: state.focusStrategy || true` を渡す（useSelect.ts 268–273行）。`autoFocus` が真のとき、選ばれている項目があればそこにフォーカスし、`'first'` / `'last'` ならその端へ（useSelectableCollection.ts 611–655行）
- `[確定]` Esc は overlay 要素の `useKeyboard` の `shortcuts.Escape` で受け、`visibleOverlays` の一番上だけを閉じる（useOverlay.ts 116–127行、65–70行）
- `[確定]` `useKeyboard` の shortcut の処理は `createEventHandler` で包まれ、`continuePropagation()` を呼ばない限り `stopPropagation()` する（createEventHandler.ts 17–66行、useKeyboard.ts 46–63行）
- `[推定]` そのため Esc は一覧の外へ伝わらず、自前のモーダルが document / window の bubble 相で Esc を聞いていても、一覧を閉じた Esc でモーダルは閉じない。根拠は React の合成イベントの `stopPropagation` がネイティブのイベントの伝播も止めること。キャプチャ相で聞いている場合は届く。確信度 70
- `[確定]` Overlay の FocusScope は既定で `restoreFocus = true`（Overlay.tsx 90–96行）。閉じたら開く前の要素（トリガー）へ戻る

---

## 3. Floating UI

読んだファイル（floating-ui/floating-ui `c3042f1f…`）:
文書の元ファイル `website/pages/docs/{misc, computePosition, useFloating, flip, size, autoUpdate, inner, FloatingPortal, FloatingFocusManager, useDismiss, FloatingOverlay, useTypeahead, react-examples}.mdx`（公開ページは https://floating-ui.com/docs/<名前> ）、ソース `packages/react/src/hooks/useDismiss.ts`。

Floating UI は位置を出す部品と、portal・フォーカス・閉じ方の部品を別々に持つ。Select の完成品は持たない（`react-examples.mdx` は例として CodeSandbox と Base UI を挙げている）。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` 文書「Misc > Clipping」（misc.mdx 116–131行）。逐語:

  > Two solutions include:
  >
  > - **Portalling**: The floating element can be appended to a container outside of the clipping ancestor.
  > - **Use fixed strategy**: Using the `'fixed'` strategy will "break" the floating element out of its parent clipping context in the majority of cases. This allows you to keep the floating element's DOM context in tact. This is not 100% guaranteed though — portalling is the only 100% reliable method.

- `[確定]` `strategy` の既定は `'absolute'`（useFloating.mdx 145–147行、computePosition.mdx 260行〜）。`'fixed'` の説明: 「the floating element is positioned relative to its nearest containing block (usually the viewport). This is useful when the reference element is also fixed to reduce jumpiness with positioning while scrolling.」（computePosition.mdx 節「strategy」）
- `[確定]` `FloatingPortal` は既定で body へ出す。文書: 「Portals the floating element into a given container element — by default, outside of the app root and into the body.」「This is necessary to ensure the floating element can appear outside any potential parent containers that cause clipping (such as `overflow: hidden`), while retaining its location in the React tree.」（FloatingPortal.mdx 3–20行）。`root` で描く先を変えられる（62–80行）
- `[確定]` `FloatingFocusManager` の `modal` の既定は `true`（FloatingFocusManager.mdx 187–219行）。非 modal で使うときは portal に `FloatingPortal` を使う必要がある: 「If you're using non-modal focus management, you must use `<FloatingPortal>` and not another portal solution.」（342–350行、節「Troubleshooting > Usage with `<FloatingPortal>`」）
- `[確定]` 外側を押したときの判定（`useDismiss` の `outsidePress`、既定 `true`、`outsidePressEvent` の既定 `'pointerdown'`）は、浮く要素・参照要素・FloatingTree の子の浮く要素の内側かどうかを見る（useDismiss.ts 320–340行）。加えて React の木の中で起きた pointerdown を `insideReactTree` の印で内側として扱う（useDismiss.ts 227–241行、525–535行）
- `[確定]` 文書は、React の木の外にある要素（例: トースト）を押しても閉じないようにするには `outsidePress` に関数を渡して除外する、と書いている（useDismiss.mdx 147–191行）

### Q2 開く向き

- `[確定]` `placement` の既定は `'bottom'`（computePosition.mdx 219–258行、useFloating.mdx 104–106行）
- `[確定]` `flip` は middleware で、自動では入らない（`middleware` の既定は `[]`、useFloating.mdx 204–206行）。`flip` の既定: `mainAxis: true`、`crossAxis: true`、`fallbackAxisSideDirection: 'none'`、`flipAlignment: true`、`fallbackPlacements: [oppositePlacement]`、`fallbackStrategy: 'bestFit'`（flip.mdx 118–460行）
- `[確定]` `size` と `flip` を一緒に使う場合、文書は `bestFit` のとき `size` を `flip` の後に置くよう書いている: 「Using `size()` together with `flip()` ... allowing it to prefer its initial placement as much as possible, until it reaches a minimum size, at which point it will flip.」（size.mdx 254–275行、節「Using with `flip()`」）
- `[確定]` 選んだ項目をトリガーに重ねる置き方は `inner` middleware が持つ。文書: 「Positions the floating element such that an inner element inside of it is anchored to the reference element ... The most common use case for this is a macOS-style select menu, where the selected item pops up directly over the target button.」（inner.mdx 3–20行）。`@floating-ui/react` のみ
- `[推定]` `inner` は今後外される方向にある。根拠はソースのファイル名が `packages/react/src/_deprecated-inner.ts` であること。ただし文書（inner.mdx）には非推奨の記述が無い（検索語 `deprecat`）。確信度 60

### Q3 一覧の幅

- `[確定]` `size` middleware の `apply` に参照要素の矩形が渡るので、それで幅を合わせる。文書の例は `minWidth: ${rects.reference.width}px`（size.mdx 337–352行、節「Match reference width」）。CSS 変数は出さない
- `[確定]` 文書「Misc > Handling large content」は、浮く要素が画面より広いときの抑えとして `max-width: calc(100vw - 10px)` を挙げている（misc.mdx 133–155行）

### Q4 一覧の高さの上限

- `[確定]` `size` middleware の `apply` が `availableWidth` / `availableHeight` を受け取る。文書: 「Represents how tall the floating element can be before it will overflow its clipping context. You'll generally set this as the `maxHeight` CSS property.」、負の値になりうるので 0 で下を抑える、とある（size.mdx 194–225行）。中身を `overflow: auto` にし `box-sizing: border-box` にする（92–97行）

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` `autoUpdate` は自動では付かない。`whileElementsMounted` に渡して付ける（`whileElementsMounted` の既定は `undefined`、useFloating.mdx 332–360行）
- `[確定]` `autoUpdate` の既定: `ancestorScroll: true`（祖先のスクロール要素がスクロールしたら位置を更新する）、`ancestorResize: true`、`elementResize: true`、`layoutShift: true`、`animationFrame: false`（autoUpdate.mdx 198–412行）
- `[確定]` 祖先がスクロールしたら閉じる口は `useDismiss` の `ancestorScroll`、既定 `false`（useDismiss.mdx 210–221行）
- `[確定]` スクロールを止める口は `FloatingOverlay` の `lockScroll`。文書: 「Whether the `<body>` is prevented from scrolling while the overlay is rendered.」。より強い方法として `react-remove-scroll` を挙げている（FloatingOverlay.mdx 40–60行）

### Q6 選択肢が多いとき

- `[確定]` `useTypeahead`: 「This is useful for creating a menu with typeahead support, where the user can type to focus an item and then immediately select it, especially if it contains a large number of items.」（useTypeahead.mdx 3–15行）
- `[確定]` React の例の一覧に「Virtualized Select」（CodeSandbox）がある（react-examples.mdx 57–60行）。仮想化の部品そのものは持たない

### Q7 開いたときのフォーカスと Esc

- `[確定]` `FloatingFocusManager` の `initialFocus` の既定は `0`（タブで移れる最初の要素）。数か ref を渡す（FloatingFocusManager.mdx 95–110行）
- `[確定]` `useDismiss` の `escapeKey` の既定は `true`（useDismiss.mdx 101–113行）。`bubbles.escapeKey` が偽（既定）なら Esc の keydown で `event.stopPropagation()` を呼ぶ（useDismiss.ts 186–187行）。文書: 「if you're dismissing a tooltip inside a dialog using the `esc` key, you likely don't want the dialog to dismiss as well until a second key press, which is the default behavior.」（useDismiss.mdx 223–252行）
- `[推定]` Esc の listener は document に付く（useDismiss.ts 404–408行。`escapeKeyCapture` で相を選ぶ）ので、自前のモーダルが window で bubble 相に聞いていれば止まるが、document でキャプチャ相に聞いていれば届く。確信度 65

---

## 4. Headless UI — Listbox

読んだファイル（tailwindlabs/headlessui `eea57cf4…`）:
`packages/@headlessui-react/src/components/listbox/listbox.tsx`（1067行）、`src/internal/floating.tsx`、`src/components/portal/portal.tsx`、`src/hooks/use-scroll-lock.ts`、`src/hooks/use-outside-click.ts`、`src/components/combobox/combobox.tsx`（`virtual` の確認のみ）。
文書: https://headlessui.com/react/listbox 。文書の元ファイルは公開されていない（`gh api repos/tailwindlabs/headlessui.com` は 404）。公開ページを取得し、節ごとの文を抜き出した。以下で文書だけを根拠にした項目は、取得ツールが抜き出した文であり、元ファイルとは突き合わせていない。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` `ListboxOptions` の `portal` の既定は `false`、`modal` の既定は `true`。`anchor` を指定すると `portal` は必ず `true` になる（listbox.tsx 509–540行。コメント「Always enable `portal` functionality, when `anchor` is enabled」）。文書（節「Component API > ListboxOptions」）も「Automatically set to true when anchor prop is set.」と書いている
- `[確定]` portal 先は `#headlessui-portal-root`（無ければ作って body に足す）。`PortalGroup` があればその target（portal.tsx 30–44行、166–196行）
- `[確定]` `anchor` を指定したときの位置は Floating UI の `useFloating` で、`strategy: 'absolute'`、`transform: false`。ソースのコメント: 「This component will be used in combination with a `Portal`, which means the floating element will be rendered outside of the current DOM tree.」（floating.tsx 196–215行）
- `[推定]` `anchor` を指定しなければ、一覧は位置を計算されず、portal もされず、DOM の元の場所に描かれる。祖先の `overflow` で切れる。根拠は `anchor == null` のとき `anchorOptions` が `undefined` で、`portal` の既定が `false` であること（listbox.tsx 621–623行、524行）。確信度 85
- `[確定]` `modal` が真で開いている間は、スクロールを止め（`useScrollLock`）、ほかの要素を inert にする（`useInertOthers`）（listbox.tsx 567–576行）。文書（節「Component API > ListboxOptions」の `modal`）: 「Whether to enable accessibility features like scroll locking, focus trapping, and making other elements inert.」
- `[確定]` 外側を押したときの判定は `useOutsideClick(isTopLayer, [buttonElement, optionsElement], ...)`。DOM の `contains` と、shadow DOM を跨ぐときの `composedPath()` で内側を判定する（listbox.tsx 243–251行、use-outside-click.ts 70–92行）。外を押して閉じたとき、押した先がフォーカスできない要素ならボタンへフォーカスを戻す
- `[推定]` 自前のモーダル（Headless UI の Dialog でないもの）の中で `anchor` を使うと、一覧は `#headlessui-portal-root` に出るので、`card.contains(target)` とフォーカスの引き戻しからは外に見える。加えて `modal` が真だとモーダル自身も inert になる。根拠は portal.tsx と listbox.tsx 571–576行。確信度 70

### Q2 開く向き

- `[確定]` `anchor.to` の既定は `'bottom'`（floating.tsx 183行）。`'selection'` を含めると、選ばれている項目をボタンの上に重ねる（listbox.tsx 608–634行で選ばれている項目の番号を `inner` に渡す。選択が無ければ最初の項目）。文書（節「Component API > ListboxOptions」の `anchor.to`）: 「Alternatively, use the selection option to position the currently selected option directly above the listbox button.」
- `[確定]` `flip` は `to !== 'selection'` のときだけ入る。`shift` は常に入る（floating.tsx 230–237行）。`selection` のときは Floating UI の `inner` を使い、少なくとも `MINIMUM_ITEMS_VISIBLE = 4` 件が見えるように内側のずらしを調整する（floating.tsx 162行、240–310行）

### Q3 一覧の幅

- `[確定]` `ListboxOptions` に CSS 変数 `--button-width` を書く（listbox.tsx 753行）。文書（節「Setting the dropdown width」）: 「The ListboxOptions dropdown has no width set by default」「use the --button-width CSS variable that's exposed on the ListboxOptions element」
- `[確定]` `size` middleware で `maxWidth: availableWidth px` を書く（floating.tsx 312–322行）

### Q4 一覧の高さの上限

- `[確定]` `size` middleware で `overflow: 'auto'` と `maxHeight: min(var(--anchor-max-height, 100vh), ${availableHeight}px)` を書く（floating.tsx 312–322行）。`gap` / `offset` / `padding` は `--anchor-gap` / `--anchor-offset` / `--anchor-padding` からも取る（floating.tsx 406–410行）
- `[判定不能]` `--anchor-max-height` が文書に載っているかは確かめられなかった。取得したページの抜き出しでは見つからなかった（検索語 `--anchor-max-height`）

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` `modal` が真（既定）なら `useScrollLock` で document のスクロールを止める（listbox.tsx 567–569行、use-scroll-lock.ts 4–14行。許す要素の既定は `document.body`）
- `[確定]` `anchor` のときは `whileElementsMounted: autoUpdate`（floating.tsx 325行）で、祖先のスクロールに付いていく（`autoUpdate` の既定は上の Floating UI の節）

### Q6 選択肢が多いとき

- `[確定]` 型打ちで飛ぶ。1文字ごとに `search`、最後の入力から 350ms で検索語を消す（listbox.tsx 720–726行）。文書のキー操作表: 「A–Z / a–z — Focuses first item that matches keyboard input」
- `[確定]` Listbox には仮想化の口が無い（listbox.tsx を `virtual` で検索して0件）。Combobox は `virtual` を持ち、`@tanstack/react-virtual` を使う（combobox.tsx 5行、106行、156行）
- `[判定不能]` 多いときに Combobox を勧める記述が文書にあるかは決着しなかった。取得したページの抜き出しでは見つからなかった（検索語 `virtual`、`Combobox`、`large`）

### Q7 開いたときのフォーカスと Esc

- `[確定]` 開いたら一覧の要素（options のコンテナ）にフォーカスする（listbox.tsx 646–654行 `container?.focus({ preventScroll: true })`）
- `[推定]` 項目の移動は `aria-activedescendant` で表し、DOM のフォーカスはコンテナに残る。根拠はコンテナにフォーカスし、項目には focus を呼ぶ箇所を見つけていないこと。確信度 65
- `[確定]` Esc は一覧の keydown で受け、`preventDefault()` と `stopPropagation()` を呼んで一覧を閉じ、ボタンへフォーカスを戻す（listbox.tsx 705–710行）。Tab も同じく閉じる（712–715行）

---

## 5. MUI（Material UI）— Select / Menu / Popover / Autocomplete

読んだファイル（mui/material-ui `fc88275f…`）:
`packages/mui-material/src/Select/SelectInput.js`、`Menu/Menu.js`、`MenuList/MenuList.js`、`Popover/Popover.js`、`Modal/{Modal.js, useModal.ts, ModalManager.ts}`、`Unstable_TrapFocus/FocusTrap.tsx`、`Popper/BasePopper.tsx`、`Autocomplete/Autocomplete.js`。
文書: `docs/data/material/components/{selects/selects.md, autocomplete/autocomplete.md, menus/menus.md, popover/popover.md}`（公開ページは https://mui.com/material-ui/react-select/ など）。
Popper.js v2: floating-ui/floating-ui の v2.x ブランチ `92195083…` の `src/createPopper.js`、`src/popper.js`、`src/modifiers/eventListeners.js`。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` Select の一覧は `Menu`（SelectInput.js 956–992行）、`Menu` は `Popover`（Menu.js 38行）、`Popover` は `Modal` の上に作られている。`Modal` は `Portal`（`disablePortal` の既定 `false`）で描き、既定で背景（Backdrop）と `FocusTrap` を持つ（Modal.js 85–111行、190–197行）
- `[確定]` Popover の portal 先は `container` prop、無ければ `anchorEl` の属する document の `body`（Popover.js 386–390行）
- `[確定]` Popover の背景は透明（`invisible: true`）で画面全体を覆う（Popover.js 392–420行の root の slotProps）。Modal の root は `position: 'fixed'`（Modal.js 39行）。紙（Paper）は `position: 'absolute'`、`overflowY: 'auto'`（Popover.js 82–90行）
- `[確定]` `FocusTrap` は `isEnabled={isTopModal}` で、一番上の Modal のときだけ閉じ込める（Modal.js 197行、useModal.ts 85行、FocusTrap.tsx 241行・314行）。Select の一覧は MUI の Dialog（Modal）の上に開くと一番上の Modal になり、Dialog の閉じ込めは止まる
- `[確定]` 文書の Select の節「With a dialog」: 「While it's discouraged by the Material Design guidelines, you can use a select inside a dialog.」（selects.md 134–138行）
- `[推定]` 自前のモーダルの中で使うと、一覧は body 直下に出て、`card.contains(target)` とフォーカスの引き戻しからは外に見える。避ける口は `MenuProps={{ container }}` か `MenuProps={{ disablePortal: true }}`。根拠は Popover.js 386–390行と、Modal.js の `disablePortal`。確信度 75

### Q2 開く向き

- `[確定]` Select は Menu に `anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}`、`transformOrigin={{ vertical: 'top', horizontal: 'center' }}` を渡す。トリガーの下に、横の中心を合わせて開く。`MenuProps` で上書きできる（SelectInput.js 956–970行）
- `[確定]` Popover は反転しない。画面から `marginThreshold`（既定 16）以上はみ出す分だけ、縦横にずらして画面に収める（Popover.js 111行、225–280行）。下に入りきらなければ上へずれ、トリガーに重なる
- `[確定]` 選んだ項目をトリガーに重ねる置き方は、今の Select には無い（`anchorOrigin` で下に置く。SelectInput.js 961–968行）
- `[確定]` Autocomplete の一覧は `Popper`（Popper.js v2）で、`placement` の既定は `'bottom'`（BasePopper.tsx 270行）。`flip` と `preventOverflow` を既定の modifier に入れる（BasePopper.tsx 162–183行）

### Q3 一覧の幅

- `[確定]` Select は、`autoWidth` が偽（既定）なら、一覧の紙に `minWidth` としてトリガーの親要素の `clientWidth` を書く。ResizeObserver で追う（SelectInput.js 274行、344–371行、861–863行、980–988行）
- `[確定]` 文書に節「Auto width」がある（selects.md 54–56行。デモのみ）
- `[確定]` Autocomplete の一覧（Popper）は `width: anchorEl.clientWidth` で、入力欄と同じ幅（Autocomplete.js 639–657行）

### Q4 一覧の高さの上限

- `[確定]` Popover の紙: `maxHeight: 'calc(100% - 32px)'`、`maxWidth: 'calc(100% - 32px)'`（Popover.js 89–90行）。Menu の紙はさらに `maxHeight: 'calc(100% - 96px)'`（Menu.js 51行）
- `[推定]` この `100%` は画面の高さになる。根拠は紙が `position: absolute` で、その親の Modal の root が `position: fixed` で画面全体を覆うこと。確信度 80
- `[確定]` Popover は、紙が画面より高いと開発時に `console.error` で「Please consider adding a `max-height`」と出す（Popover.js 248–260行）
- `[確定]` Autocomplete の一覧の箱は `maxHeight: '40vh'`（Autocomplete.js 339行）

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` Modal は既定でスクロールを止める（`disableScrollLock` の既定 `false`、Modal.js 89行）。止め方は、コンテナ（既定 body。html が `overflow-y: scroll` ならその親）に `overflow: hidden` を付け、スクロールバーの幅だけ `padding-right` を足す（ModalManager.ts 141–190行）
- `[確定]` Popover で `disableScrollLock` を真にしたときだけ、window の `scroll` で位置を計算し直す（Popover.js 303–308行）。window の `resize` では常に計算し直す（debounce、Popover.js 342–350行）
- `[推定]` モーダルの本体のような途中のスクロール要素は、ホイールが透明の背景に当たるので動かない。根拠は背景が画面全体を覆う `invisible` の Backdrop であること。確信度 70
- `[確定]` Autocomplete の Popper は Popper.js v2 の既定（`strategy: 'absolute'`、`eventListeners` の `scroll = true`・`resize = true`）で、祖先のスクロールに付いていく（v2.x `src/createPopper.js` 19–23行、`src/popper.js` 16–28行、`src/modifiers/eventListeners.js` 14行）

### Q6 選択肢が多いとき

- `[確定]` 文書の Select: 「If you are looking for more advanced features, like combobox, multiselect, autocomplete, async or creatable support, head to the `Autocomplete` component.」（selects.md 23–28行、節「Advanced features」）
- `[確定]` 文書の Select に節「Native select」があり、携帯では OS の select を使うほうが操作しやすいと書く（selects.md 66–71行）
- `[確定]` 文書の Autocomplete に節「Virtualization」があり、「Search within 10,000 randomly generated options. The list is virtualized thanks to react-window.」（autocomplete.md 501–503行）。無限読み込みの例は `@tanstack/react-virtual`（293–295行）
- `[確定]` Select の一覧（MenuList）は型打ちで項目へ移る。1文字のキーで `textCriteria` に足し、項目の文字の先頭と比べる（MenuList.js 40–60行、277–305行）

### Q7 開いたときのフォーカスと Esc

- `[確定]` Menu の `variant` の既定は `'selectedMenu'`、`autoFocus` の既定は `true`。`autoFocusItem` が真のとき、`selectedMenu` なら選ばれている項目、`menu` なら最初の項目にフォーカスする（Menu.js 68–98行、321–324行、MenuList.js 110–120行・353–357行）
- `[確定]` Esc は Modal の keydown で受け、一番上の Modal のときだけ `event.stopPropagation()` して `onClose(event, 'escapeKeyDown')` を呼ぶ。コメント「Swallow the event, in case someone is listening for the escape key on the body.」（useModal.ts 125–143行）
- `[確定]` 透明の背景を押すと `onClose(event, 'backdropClick')`（useModal.ts 150–156行）

---

## 6. Base UI — Select

読んだファイル（mui/base-ui `f4b2a21c…`）:
`packages/react/src/select/positioner/{SelectPositioner.tsx, SelectPositionerCssVars.ts}`、`select/popup/SelectPopup.tsx`、`select/root/SelectRoot.tsx`、`select/portal/SelectPortal.tsx`、`packages/react/src/internals/{useAnchorPositioning.ts, constants.ts}`。
文書: `docs/src/app/(docs)/react/components/select/page.mdx`（公開ページは https://base-ui.com/react/components/select ）。

### Q1 一覧が枠の中で切れるのを防ぐ仕組み、モーダルの中での扱い

- `[確定]` `Select.Portal` は Base UI 内部の `FloatingPortal` で描き、既定で body に足す。コメント「By default, the portal element is appended to `<body>`.」（SelectPortal.tsx 1–25行）。文書の Anatomy も `Select.Portal` で包む（page.mdx 20–57行）
- `[確定]` 位置の `positionMethod` の既定は `'absolute'`（useAnchorPositioning.ts 153行、`strategy: positionMethod` を 445行で Floating UI に渡す）。選んだ項目をトリガーに重ねるモードのときは固定の style（`FIXED`）を使う（SelectPositioner.tsx 121–122行）
- `[確定]` Root の `modal` の既定は `true`。説明: 「`true`: user interaction is limited to the select: document page scroll is locked and pointer interactions on outside elements are disabled.」（SelectRoot.tsx 88行、731–739行）。modal のときは内部の背景（`InternalBackdrop`、トリガーの部分は切り抜く）を描く（SelectPositioner.tsx 266行）
- `[確定]` 一覧のフォーカスは `FloatingFocusManager` の `modal={false}` で管理する（SelectPopup.tsx 475–486行）。DOM のフォーカスは閉じ込めない
- `[推定]` 自前のモーダルの中で `Select.Portal` を使うと、一覧は body に出るので、`card.contains(target)` の判定とフォーカスの引き戻しからは外に見える。`Select.Portal` には `container` の口がある（SelectPortal.tsx 37–43行の props 型「A parent element to render the portal element into.」）。確信度 75

### Q2 開く向き

- `[確定]` `alignItemWithTrigger` の既定は `true`。説明: 「Whether the positioner overlaps the trigger so the selected item's text is aligned with the trigger's value text. This only applies to mouse input and is automatically disabled if there is not enough space.」（SelectPositioner.tsx 60行、300–305行）。絞り込みのある select では無視する（71行）。タッチで開いたときは無効（84–85行）
- `[確定]` 文書「Positioning」（page.mdx 62–77行）: 空きが足りず一覧が縦に小さくなりすぎるときは通常の置き方へ戻る。`<Select.Positioner>` の `min-height` で戻りやすさを変えられる。トリガーが画面の上下の端から 20px 以内でも戻る。重ねるモードでは `side` や `align` は効かない
- `[確定]` 通常の置き方の既定は `side: 'bottom'`、`align: 'center'`、`sideOffset: 0`、`sticky: false`（useAnchorPositioning.ts 153–162行）。Select の衝突回避は `DROPDOWN_COLLISION_AVOIDANCE = { fallbackAxisSide: 'none' }`（SelectPositioner.tsx 61行、constants.ts 18–20行）。`flip` と `size` を使う（useAnchorPositioning.ts 269行、327行）
- `[確定]` 文書の「Usage guidelines」: 「The select popup by default overlaps its trigger so the selected item's text is aligned with the trigger's value text.」（page.mdx 13–18行）

### Q3 一覧の幅

- `[確定]` Positioner が CSS 変数 `--anchor-width`、`--anchor-height`、`--available-width`、`--available-height`、`--transform-origin` を出す（SelectPositionerCssVars.ts 全25行）
- `[推定]` 一覧の幅をトリガーに揃えるのは利用者の CSS（`min-width: var(--anchor-width)` など）。根拠は変数を出すだけで幅を指定する箇所を見つけていないこと。確信度 70

### Q4 一覧の高さの上限

- `[確定]` 重ねるモードでは、画面の高さから上下の margin を引いた値を `maxHeight` にし、`min-height` が未指定なら 100px を下限にする（SelectPopup.tsx 283–319行）
- `[確定]` 通常の置き方では `--available-height` を出す（SelectPositionerCssVars.ts）。`size` middleware で測る（useAnchorPositioning.ts 327行）

### Q5 開いている間に周りがスクロールしたとき

- `[確定]` 重ねるモードのとき、または `modal` が真のとき、開いている間はスクロールを止める（SelectPositioner.tsx 96–101行 `useAnchoredPopupScrollLock((alignItemWithTriggerActive || modal) && open, ...)`）
- `[確定]` 重ねるモードでは、トリガーへの追従（`disableAnchorTracking`）を既定で切る（SelectPositioner.tsx 116行）。追従するとき `autoUpdate` に `elementResize` と `layoutShift` を渡す（useAnchorPositioning.ts 420–448行）

### Q6 選択肢が多いとき

- `[確定]` 文書の「Usage guidelines」: 「**Input-triggered popups**: Use Combobox when you want an input to trigger the popup.」（page.mdx 15行）
- `[確定]` 絞り込み（Filtering、Preview）の機能があり、一覧の上に入力欄を置く（page.mdx 233–359行）。そのときは重ねるモードは効かない（359行）
- `[確定]` 型打ちは `useTypeahead`（SelectRoot.tsx 405–420行）。絞り込みのある select では型打ちを入力欄に任せる（408行のコメント）。文書: 「Typing on the closed trigger selects the first item whose label starts with the typed text, as in a plain select, without opening it.」（page.mdx 351–358行、節「Filtering > Focus and keyboard」）
- `[確定]` 仮想化の例は Autocomplete の文書にある（`docs/src/app/(docs)/react/components/autocomplete/demos/virtualized/`）。Select の文書には無い（page.mdx を `virtual` で検索して0件）

### Q7 開いたときのフォーカスと Esc

- `[確定]` 文書（節「Filtering > Highlighting」）: 「The popup opens on the selected item: it is highlighted and scrolled into view. Without a selection, opening the select from the keyboard highlights the first item, or the last item with ArrowUp.」（page.mdx 343–347行）
- `[推定]` 絞り込みの無い select でも、開いたら選ばれている項目を強調して画面に入れる。根拠は上の文が絞り込みの節にあることと、SelectPopup.tsx 253–257行が `selectedIndex` の項目の文字を使って位置を出していること。確信度 70
- `[確定]` 閉じる理由に `escapeKey` と `outsidePress` がある（SelectRoot.tsx 812–813行）。`useDismiss` は Base UI 内部の版（SelectRoot.tsx 14行、333行）
- `[判定不能]` Base UI 内部の `useDismiss` が Esc の伝播を止めるかは読んでいない。探した場所: SelectRoot.tsx、SelectPopup.tsx。検索語: `Escape`、`stopPropagation`

---

## 既定の振る舞いの比較（Q1・Q2・Q5）

| 対象 | Q1 一覧を描く場所と位置の指定（既定） | Q2 開く向き（既定） | Q5 開いている間のスクロール（既定） |
| --- | --- | --- | --- |
| Radix Select | portal は別部品 `Select.Portal`（使えば body）。位置は `position: fixed` | 選んだ項目をトリガーに重ねる（`item-aligned`）。`popper` なら下・`align: start`・flip あり | `react-remove-scroll` で外のスクロールを止める。window の blur と resize で閉じる |
| React Aria Select | 常に portal（body）。位置は `position: absolute` | `bottom start`、空きが大きければ反転（`shouldFlip: true`） | ルート要素を `overflow: hidden` にし、全面の透明の underlay を被せる |
| Floating UI | portal は `FloatingPortal`（body）を別に使う。`strategy` の既定は `absolute` | `bottom`。flip は middleware を入れたときだけ | 何もしない。`autoUpdate` を付ければ付いていく（祖先のスクロールで更新） |
| Headless UI Listbox | `anchor` を付ければ portal（`#headlessui-portal-root`）と `absolute`。付けなければ元の場所 | `anchor` の `to` の既定は `bottom`。`selection` で重ねる（そのとき flip なし） | `modal: true` で document のスクロールを止める。`anchor` なら `autoUpdate` |
| MUI Select | Modal の portal（body）。紙は全面 fixed の root の中で `absolute` | トリガーの下・中心合わせ。反転せず画面内へずらす | Modal が body を `overflow: hidden` にする。全面の透明の背景を被せる |
| Base UI Select | `Select.Portal`（body）。`positionMethod` の既定は `absolute`、重ねるモードは固定の style | 選んだ項目をトリガーに重ねる（マウスのときだけ）。空きが無ければ下・中心合わせ | 重ねるモードか `modal: true`（既定）でスクロールを止める |
