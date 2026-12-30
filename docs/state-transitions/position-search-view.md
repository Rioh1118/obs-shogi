# 状態遷移表: 局面検索の画面

対象は局面検索のパネルである。コードは `src/features/position-search/` の `ui/PositionSearchPanel.tsx`、`ui/OpenedPositionSearch.tsx`、`ui/PositionSearchHitList.tsx`、`ui/PositionHitItem.tsx`、`model/useSearchedPosition.ts`、`model/useSearchSession.ts`、`model/useHitSelection.ts` である。`useSearchedPosition` は、検索する局面（`queryKey`）を保持する。`useHitSelection` は、選択しているヒット（`hit`）と、開けなかったヒット（`refused`）を保持する。`useSearchSession` は、検索の開始の状態（`launch`）を保持する。`launch` は、開始していない（`idle`）、開始の結果を待っている（`launching`）、検索の識別子（`requestId`）がある（`started`）、開始に失敗した（`failed`）のいずれかである。ヒットと、検索の完了と失敗は `PositionSearchProvider`（`src/entities/search/model/provider.tsx`）が保持して、パネルは `requestId` を指定して読み取る。`PositionSearchProvider` の中の処理と、Rust の索引の状態は、この表の対象ではない。索引の状態は `docs/state-transitions/search.md` に記載している。画面に表示する文は `docs/spec/screens/position-search.md` に記載している。

ヒットは、検索が完了する前に、分割して届く。検索中でヒットがある状態（L-strm）は、通常の状態である。この状態で行を操作できないと、利用者は、全部のヒットが届くまで操作できない。1つの行には、選択、ポインタを重ねた状態、フォーカスの3つが、別々に成立する。

確認する動作: ヒットが届いて一覧の順序が変わる間も、利用者が選択した行、Enter キーで開く行、フォーカスがある行が同じ行であり、破棄した検索の結果を表示しないか。

## 要約

- 組み合わせは119個である。「テストなし」のセルはない
- 「仕様なし」のセルは5個である。保持している検索が破棄された場合（reopen）の5個である
- 次に実施する作業は、決定する事項が1件、画面で動作確認する事項が2件である

## 状態

| ID       | 名前                         | 条件式                                | 値を設定する箇所         |
| -------- | ---------------------------- | ------------------------------------- | ------------------------ |
| L-closed | パネルを閉じている           | `isOpen` が偽                         | `useURLParams`           |
| L-idle   | 検索していない               | 検索を開始していない                  | `useSearchSession`       |
| L-load   | 検索中で、ヒットがない       | `isSearching` が真で、ヒットが0件     | `useSearchSession`       |
| L-strm   | 検索中で、ヒットがある       | `isSearching` が真で、ヒットが1件以上 | `PositionSearchProvider` |
| L-hits   | 完了して、ヒットがある       | 検索中でも失敗でもなく、1件以上       | `PositionSearchProvider` |
| L-empty  | 検索中ではなく、ヒットがない | 検索中でも失敗でもなく、0件           | `PositionSearchProvider` |
| L-err    | 失敗                         | `error` が `null` ではない            | `useSearchSession`       |

- `isOpen` は `params.modal === "position-search"` である。偽の間は、パネルは何もレンダーしない。`src/pages/WorkspacePanels.tsx` は、`PositionSearchPanel` を、`isOpen` の値に関係なくレンダーする。`PositionSearchPanel` は、`isOpen` が真の間だけ、内容の `OpenedPositionSearch` をマウントする。`PositionSearchPanel` をマウントしていない場合も、L-closed に含める
- 検索する局面（`queryKey`）は、`params.sfen` がある場合は、その局面である。ない場合は、パネルを開いた時点の盤の局面で、「今の局面で検索」を押すまで変わらない。盤の局面が検索した局面と異なること（`hasBoardMoved`）は、この表の状態とは別に判定する。`params.sfen` が変わった場合は、`OpenedPositionSearch` をマウントし直す。L-idle の「検索を開始していない」は、パネルを開いた後に、`useSearchSession` が `searchPosition` を呼び出していないことである。パネルを開いた時点で、`queryKey` が `null` の場合だけ成立する
- `isSearching` は、`launch` が `launching` の場合と、`isSearchingRequest(requestId)` が真の場合に真である。`launch` は、`searchPosition` を呼び出してから、その結果が届くまで `launching` である。`isSearchingRequest` は、`requestId` のセッションがあり、セッションが完了していない間、真を返す
- `error` は、`launch` が `failed` の場合は開始の失敗の文、それ以外の場合はセッションの `error` である。`error` が `null` ではない間は、`isSearching` は偽である。セッションの `error` を設定する処理（reducer の `search_error`）は、セッションを完了にする
- ヒットは、`getHitsByRequestId(requestId)` が返す配列（`hits`）である。一覧に表示する順序は `useOrderedPositionHits` が決定する（`docs/spec/screens/position-search.md` の「並び順」）
- 選択している行の番号（`activeIndex`）は、state ではなく、`hits.indexOf(selectedHit)` で計算する。`selectedHit` が `null` の場合と、一覧にない場合は、0（先頭の行）である。ヒットが1件以上ある間は、必ず1行を選択している
- `refused` は、開けなかったヒットのキー（`hitKey`）と、理由である。選択している行のキーが、このキーと一致する間だけ、一覧の上に理由を表示する（`docs/spec/screens/position-search.md` の「エラーの表示」）
- 行の表示は、3つの条件で決まる。選択している行は、選択の背景色で表示する。ポインタを重ねた場合の背景色は、選択していない行だけに適用する（`:hover:not(.pos-hit--active)`）。フォーカスの枠は `:focus-visible` で表示して、背景色を変更しない。`tabIndex` は、選択している行だけが0で、他の行は-1である。選択している行は、レンダーの後に、フォーカスを受け取る（`PositionHitItem` のエフェクト）
- 索引の状態（`indexHealth`）と、検索の間に索引が変わったこと（`isStale`）は、この表の状態とは別に判定する。一覧の上と、L-empty の文に表示する（`docs/spec/screens/position-search.md` の「状態」）

## イベント

| ID         | 名前                                 | 発生元                    |
| ---------- | ------------------------------------ | ------------------------- |
| chunk      | ヒットが届く                         | `PositionSearchProvider`  |
| done       | 検索が完了する                       | `PositionSearchProvider`  |
| fail       | 検索が失敗する                       | `searchPosition` と Rust  |
| requery    | 検索する局面が、別の局面に変わる     | `queryKey`                |
| close      | パネルを閉じる                       | `closeModal`              |
| click      | 行をクリックする                     | 利用者の操作              |
| dblclick   | 選択している行を、続けてクリックする | 利用者の操作              |
| arrow      | 選択を移動するキー                   | 利用者の操作              |
| enter      | Enter キー                           | 利用者の操作              |
| offscr     | 選択している行が DOM からなくなる    | react-window              |
| open       | パネルを開く                         | URL の `modal`            |
| retry      | もう一度検索する                     | 利用者の操作              |
| started    | 検索の開始が受け付けられる           | `searchPosition` の戻り値 |
| superseded | 検索の開始が受け付けられない         | `searchPosition` の戻り値 |
| late       | 破棄した開始の結果が届く             | `searchPosition` の戻り値 |
| reopen     | 保持している検索が破棄される         | `PositionSearchProvider`  |
| unmount    | コンポーネントをアンマウントする     | React                     |

- chunk、done、fail は、パネルが保持している `requestId` の検索の結果である。パネルは、`PositionSearchProvider` の値を読み取るだけで、処理を実行しない
- chunk は、Rust が発行するイベントそのものではない。`PositionSearchProvider` は、Rust から届いたヒットを、50ミリ秒（`FLUSH_MS`。`src/entities/search/model/hitBuffer.ts`）ごとにまとめて、state に追加する。done と fail では、まとめている途中のヒットを先に追加する。この表からテストを作成する場合は、Rust のイベントを1つ発行しても、時間を進めるまで行が表示されない
- fail は2種類ある。検索の開始の失敗は、`searchPosition` が例外を発生させた場合で、started の前に発生する。セッションの失敗は、Rust が検索の失敗のイベントを発行した場合で、started の後に発生する。Rust（`src-tauri/src/search/query.rs` の `Searches::start`）が失敗のイベントを発行するのは、ヒットのイベントを発行する前だけである
- requery は、`queryKey` が、前と異なる値に変わることである。利用者が「今の局面で検索」を押した場合と、盤に局面がない間に開いて、盤に局面を表示した場合に発生する。`queryKey` が `null` に戻ることはない。盤の局面がなくなっても、検索した局面を保持する
- retry は、「もう一度検索」を押すことである。ボタンは、L-err と、失敗した後もヒットが残っている状態だけに表示する
- close は、Escape キー、「閉じる」、作業画面の「局面検索」、ヒットを開いた後の `closeModal`、別のモーダルを開く操作で発生する。どれも、URL の `modal` を変更して、`isOpen` を偽にする
- 「開く」を押した場合は、enter と同じ処理を実行する
- click と dblclick は、行の `onClick` が、クリックの回数（`MouseEvent` の `detail`）と、その行を選択しているかどうかで判定する。回数が2以上で、その行を選択している場合が dblclick である。その他の場合は click である
- arrow は、`↓` と `↑`、割り当てを変更できる操作（`positionSearch.nextHit`、`positionSearch.previousHit`。割り当ての初期値は `j` と `k`）である。`↓`、`↑`、Enter キーは、修飾キーを同時に押した場合は処理しない（`isUnmodified`）
- offscr は、利用者の操作ではない。一覧（react-window の `List`）は、表示する範囲の外の行を、DOM から削除する
- started、superseded と、検索の開始の失敗は、最後に実行した開始の結果である。late は、結果が届く前に破棄した開始の結果である。`useSearchSession` は、開始の番号（`launchSeqRef`）で、2つを区別する。開始を破棄するイベントは、requery、close、unmount、superseded である
- superseded は、`PositionSearchProvider` の `searchPosition` が返す。識別子が届く前に、`PositionSearchProvider` が索引を開き直した場合である
- reopen は、パネルが `requestId` を保持している間に、`PositionSearchProvider` が索引を開き直すことである。`PositionSearchProvider` は、索引を開き直す場合（`openProject`）に、全部のセッションを破棄する（reducer の `open_start`）。パネルが `requestId` を保持する前（started の前）に開き直した場合は、開始の結果が superseded になる
- unmount は、`useSearchSession` のエフェクトのクリーンアップを実行する
- 条件が成立しなくなるイベントは、offscr、reopen と、選択しているヒットが一覧からなくなる chunk である。値を変更しない再初期化は、close の後の open、unmount の後の open、superseded の後の開始である。処理の途中での利用者の操作は、L-load と L-strm での click、dblclick、enter、arrow、close と、requery である。処理の失敗は、fail、superseded と、dblclick と enter でヒットを開けなかった場合である

## 遷移

テストは、ファイルの名前を記載していない場合は、`src/features/position-search/ui/__tests__/PositionSearchPanel.test.tsx` にある。このファイルのテストは、`usePositionSearch` をモックに置き換えている。モックは、`requestId` がある間は、セッションと、ヒットを返す。検索中であるか（`searching`）、失敗（`error`）、検索中に索引が変わったこと（`stale`）は、テストごとに指定する。指定しない場合は、失敗がない、完了したセッションである。`PositionSearchHitList.test.tsx` は、同じディレクトリにあり、一覧だけをレンダーする。

### 全部の状態

- late: 開始が受け付けられていた場合は、その検索を取り消して（`cancelSearch`）、結果を破棄する（`clearSearch`）。受け付けられなかった場合と、失敗した場合は、何も実行しない。状態を変更しない
  - テスト: 「捨てた起動が解決しても、走っている起動は「検索しています」のまま」「捨てた起動が失敗しても、走っている起動にエラーは出ない」「rid が分かる前に unmount されても、解決した側が取り下げて捨てる」。L-load と L-closed で検査する。取り消しと破棄の呼び出しは、L-closed のテストだけが検査する
- unmount: 保持している検索（`inFlightRidRef`）があれば、取り消して、結果を破棄する。開始の番号を進めるので、届いていない開始の結果は late になる。L-closed に遷移する。L-closed では、保持している検索がないので、取り消しを呼び出さない
  - テスト: 「パネルを unmount するとき、進行中の検索を取り下げたうえで結果も捨てる」「閉じた後に unmount されても、同じ検索を2度は取り下げない」「unmount して張り直されても、「検索しています」で固まらない」

### L-closed（パネルを閉じている）

- open: `queryKey` が `null` の場合は、検索しないで、L-idle に遷移する。`null` ではない場合は、`searchPosition` を呼び出して、L-load に遷移する。引数は、局面が `queryKey`、`chunkSize` が300である。選択しているヒットと、開けなかったヒットは `null` である
  - テスト: 「検索する局面がない場合は、検索しないで、ないことを表示する」「局面を渡されたら局面と区切りの大きさを添えて検索する」「局面を渡されたら、盤の現在局面より渡された局面を検索する」「局面を渡されなければ、盤の現在局面を検索する」
- requery: 盤の局面が変わっても、検索しない。状態を変更しない
  - テスト: 「閉じている間に局面が変わっても、無くなっても、検索しない」
- close、retry: 発生しない
- chunk、done、fail、started、superseded、reopen: 発生しない。アンマウントのクリーンアップが、開始の番号を進める。閉じた後に届く開始の結果は late である
- click、dblclick、enter、arrow、offscr: 発生しない。パネルをレンダーしていない

### L-idle、L-load、L-strm、L-hits、L-empty、L-err（パネルを開いている状態）

- open: 発生しない
- close: 保持している検索があれば、取り消して、結果を破棄する。`OpenedPositionSearch` をアンマウントするので、`launch`、選択しているヒット、開けなかったヒットは失われる。L-closed に遷移する。開き直すと、同じ局面でも、検索し直す
  - テスト: 「閉じたら取り下げて捨て、開き直すと断りの無い状態から検索し直す」。L-hits から検査する。started の前の L-load で閉じた場合は検査していない。アンマウントの場合は、「rid が分かる前に unmount されても、解決した側が取り下げて捨てる」が検査する

### L-idle（検索していない）

- requery: L-closed の open と同じ引数で `searchPosition` を呼び出して、L-load に遷移する
  - テスト: 「局面が無いうちに開いても、局面が届いたら検索を始める」
- retry: 発生しない
- chunk、done、fail、started、superseded、reopen: 発生しない。検索を開始していない

### L-idle、L-load、L-empty、L-err（行がない状態）

- click、dblclick、offscr: 発生しない。行がない
- enter、arrow: 選択しているヒットがないので、何も実行しない。状態を変更しない
  - テスト: 「要求が立つまでヒットは1件も無く、Enter は何もしない」。started の前の L-load で、Enter キーだけを検査する

### L-load、L-strm、L-hits、L-empty、L-err（検索を開始した後の状態）

- requery: 保持している検索があれば、取り消して、結果を破棄する。選択しているヒットと、開けなかったヒットを `null` にする。新しい局面で `searchPosition` を呼び出して、L-load に遷移する。押したボタンが DOM からなくなるので、先にフォーカスをパネルに移動する
  - テスト: 「盤の局面が変わっても検索し直さないで、「今の局面で検索」で検索し直す」「「今の局面で検索」は、前の検索を取り消して、選択と、開けなかった理由を消す」。どちらも L-hits から検査する。L-strm と、started の前の L-load では、URL の `sfen` が変わってマウントし直す場合を、「検索中に局面が変わったら、前の検索を取り下げて、届いているヒットを捨てる」と「捨てた起動が解決しても、走っている起動は「検索しています」のまま」が検査する
- retry: L-err 以外では発生しない。L-err では、`searchedKeyRef` を `null` にして、同じ局面で `searchPosition` を呼び出す。L-load に遷移する
  - テスト: 「起動が失敗したら、理由と、もう一度検索する操作を表示する」
- reopen: 仕様なし。現在の動作では、`requestId` のセッションがなくなるので、ヒットが0件になり、`isSearching` が偽に、`error` が `null` になる。L-empty に遷移して、一覧は0件の文を表示する。`searchedKeyRef` が `queryKey` と同じなので、検索し直さない。L-load では、started の後だけ発生する。L-err では、セッションの失敗の場合だけ発生する。L-empty では、状態も表示も変わらない

### L-load（検索中で、ヒットがない）

- started: `launch` を `started` にして、`requestId` を保持する。遷移先は、その時点のセッションで決まる。セッションが完了していなくて、ヒットがない場合は、L-load のままである。ヒットがある場合は L-strm に、完了していてヒットがある場合は L-hits に、完了していてヒットがない場合は L-empty に、失敗している場合は L-err に遷移する
  - テスト: 「起動が解決するまでは「検索しています」、届いた後は件数を表示する」。L-hits に遷移する場合を検査する。L-load のままの場合と、L-strm に遷移する場合は、「0件のまま終わったら、0件の文を表示する」と「ヒットが届いている間も、終わるまでは「検索しています」を表示する」が検査する
- superseded: `searchedKeyRef` を `null` にして、同じ局面で `searchPosition` を呼び出す。L-load のままである
  - テスト: 「受け付けられなかった検索は、rid を採用せず撃ち直せる状態に戻る」
- chunk: 行を表示して、先頭の行を選択する。選択した行が、フォーカスを受け取る。L-strm に遷移する
  - テスト: `PositionSearchHitList.test.tsx` の「検索中でも、届いたヒットは選べる」「選択している行が焦点を持つ」。一覧だけをレンダーするテストである。L-load から L-strm への遷移は、「検索中に届いたヒットの選択を、検索が終わっても保つ」が検査する
- done: L-empty に遷移する。一覧は、索引の状態に対応する0件の文を表示する（`docs/spec/screens/position-search.md` の「一覧の位置に表示する文」）
  - テスト: 「0件のまま終わったら、0件の文を表示する」
- fail: 検索の開始の失敗では、`launch` を `failed` にして、失敗の文を保持する。セッションの失敗では、パネルは処理を実行しない。どちらも L-err に遷移して、一覧の位置に失敗を表示する
  - テスト: 「起動が失敗したら、理由と、もう一度検索する操作を表示する」。セッションの失敗は、ヒットがある場合だけを、「検索が途中で失敗したら、届いたヒットを残して、理由を表示する」が検査する

### L-strm（検索中で、ヒットがある）

- chunk: 一覧にヒットを追加して、並べ直す。選択しているヒットは、番号が変わっても、選択したままである。開けなかった理由の表示も、開けなかったヒットの行に対応したままである。利用者が行を選択していない場合（`hit` が `null`）と、選択しているヒットが一覧からなくなった場合は、先頭の行を選択する。L-strm のままである
  - テスト: 「チャンクが届いて並び替わっても、断りは押した行に付いたまま」「選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない」「並び替えで選択行の添字が動いても、途中で別の行が選ばれない」「選んだ行の実体が届き直して見失ったら、先頭の行を開く」。`isSearching` が偽の状態で検査する
- done: L-hits に遷移する。行と選択は変わらない
  - テスト: 「検索中に届いたヒットの選択を、検索が終わっても保つ」
- fail: 発生しない。Rust は、ヒットのイベントを発行した後に、失敗のイベントを発行しない。`PositionSearchNotes` は、ヒットがある状態で `error` を受け取った場合に、行を残して、一覧の上に失敗の文と「もう一度検索」を表示する処理を保持している
- started、superseded: 発生しない。`requestId` を保持した後である

### L-strm、L-hits（行がある状態）

- click: クリックした行のヒットを選択する。ヒットを開かない。選択した行が、フォーカスを受け取る。開けなかった理由は、別の行を選択している間は表示しない。状態を変更しない
  - テスト: `PositionSearchHitList.test.tsx` の「検索中でも、届いたヒットは選べる」「1打目では開かない」「1打目と別の行に落ちた2打目では開かない（車輪で送ってから押した行）」
- dblclick、enter: 選択しているヒットを開く（`accept`）。索引がヒットの棋譜のパスを返さない場合は、理由（`no-path`）を `refused` に格納して、パネルを閉じない。パスがある場合は、`startNavigationToHit` を呼び出す。移動を開始できた場合は、`closeModal` を呼び出す（close が発生する）。開始できなかった場合は、理由（`not-in-tree` または `tree-unavailable`）を `refused` に格納して、パネルを閉じない。パネルを閉じない場合は、状態を変更しない
  - テスト: 「移動できたら閉じる」「ツリーに無くて移動できなければ、閉じずにその場で断る」「索引にパスが無いヒットは、閉じずに別の断りを出す（移動は試みない）」「ツリーをまだ読めていなければ、警告の tier で断る」と、`PositionSearchHitList.test.tsx` の「2打とも同じ行なら開く」「3打目でも、直前の打鍵と同じ行なら開く」。Enter キーが、フォーカスがある行ではなく、選択している行を開くことは、2つの行が異なる状態では検査していない
- arrow: 選択を、次の行または前の行に移動する。一覧の端では移動しない。選択した行が、フォーカスを受け取る。一覧は、選択した行を表示する位置にスクロールする（`useFollowActiveRow`）。移動した方向を記録して、続きの手を先に読み込む行の決定に使用する。開けなかった理由は、別の行を選択している間は表示しない。状態を変更しない
  - テスト: 「j と k、↓ と ↑ で選択が動き、端では止まる」「別のヒットを選び直したら断りは引っ込む」「先読みするのは直前に動いた向きの次の行」「端で止まったときは、先読みの向きを変えない」と、`PositionHitItem.test.tsx` の「表示していない行へ選択が移ったら、フォーカスを一覧に預ける」、`useFollowActiveRow.test.tsx` の「選択した行が変わったら、その行が見える位置まですぐに動かす」
- offscr: 行のレイアウトエフェクトのクリーンアップが、行が DOM からなくなる前に、フォーカスを一覧の要素（`role="listbox"`）に移動する。行が DOM に戻ると、行がフォーカスを受け取る。選択は変わらない
  - テスト: `PositionHitItem.test.tsx` の「選択している行がスクロールで DOM からなくなったら、フォーカスを一覧に預ける」。行を1つだけレンダーするテストである

### L-hits（完了して、ヒットがある）

- chunk、done、fail: 発生しない。Rust は、完了のイベントを、ヒットのイベントの後に発行する
- started、superseded: 発生しない。`requestId` を保持した後である

### L-empty（検索中ではなく、ヒットがない）

- chunk、done、fail、started、superseded: 発生しない。検索が完了した後、または、セッションが破棄された後である

### L-err（失敗）

- chunk、done、fail、started、superseded: 発生しない。検索が失敗した後である

## 不変条件

1. Enter キーで開く行は、選択している行の1行だけである。フォーカスは、選択している行にある。選択、ポインタ、フォーカスが別の行にある状態を、利用者に表示しない
2. ポインタを重ねた場合の表示は、選択の表示を変更しない。選択している行にポインタを重ねても、背景色は変わらない
3. 行の表示は、その行の領域の外に出ない。行の高さは、固定の値を指定しないで、実際の高さを測定する（`useDynamicRowHeight`）。テストは `PositionSearchHitList.test.tsx` の「行の高さを決め打たない（カードがスロットからはみ出せる形を作らない）」である
4. 操作できないように表示している行は、キーボードでも操作できない。キーボードで操作できる行は、操作できないように表示しない。現在のコードは、検索中も、行を無効にしない。テストは `PositionSearchHitList.test.tsx` の「検索中でも、届いたヒットは選べる」である
5. ヒットを開く操作は、利用者が同じ行を2回指定した場合だけ実行する。ポインタを移動しないで一覧がスクロールした場合に、2回目のクリックを、別の行を開く操作にしない。テストは `PositionSearchHitList.test.tsx` の「1打目と別の行に落ちた2打目では開かない（車輪で送ってから押した行）」である
6. パネルが表示するヒットは、最後に開始した検索のヒットだけである。パネルは、`requestId` を指定してヒットを読み取り、破棄した開始の結果が届いた場合は、その検索を取り消して破棄する

- `searchPosition` とイベントの名前は、`entities/search` の `index.ts` から export しない。`PositionSearchProvider` を使用しない検索は、破棄した検索の結果を除く処理を経由しないためである

## 設計の判断

- 選択しているヒットは、オブジェクトの参照で保持して、開けなかったヒットは、キー（`hitKey`）で保持する。chunk が届くと一覧の順序が変わるので、選択している行を、番号では追跡できない。`PositionSearchProvider` は、届いたヒットのオブジェクトをそのまま保持するので、`hits.indexOf(selectedHit)` で、同じヒットを検索できる。キーを使用するのは、レンダーの後も保持する対象（開けなかったヒット）だけである。選択の追跡にキーを使用すると、選択した行までの全部のヒットのキーを作成することになる。テストは「選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない」である
- 選択について state に保持するのは、選択しているヒット（`hit`）だけである。番号を state に保持しない。番号も保持すると、並べ直した後の1回のレンダーで、利用者が選択していない行を、選択している行として表示する。テストは「並び替えで選択行の添字が動いても、途中で別の行が選ばれない」である
- フォーカスは、選択に合わせる。独立した状態にしない。2つが別の行にあると、Enter キーで開く行（選択している行）と、フォーカスの枠がある行が異なる。パネルを開いた直後は、行がないので、パネルの要素がフォーカスを受け取る。最初のヒットが届いた時点で、先頭の行がフォーカスを受け取る。パネルの外にフォーカスがある場合は、どちらも移動しない（`mayTakeFocus`）。パネルを開いたまま盤を操作している間に、ヒットが届いて、フォーカスが移動することを防ぐためである
- dblclick は、ブラウザの `dblclick` イベントを使用しないで、`click` イベントのクリックの回数と、選択している行で判定する。理由は `docs/spec/screens/position-search.md` の「操作と結果」に記載している
- 検索中も、行を操作できる。理由は `docs/spec/screens/position-search.md` の「操作と結果」に記載している
- offscr では、フォーカスを一覧の要素に移動する。移動しない場合、WebKit では、フォーカスが `<body>` に移動して、`j`、`↓`、Enter キーが動作しない。この動作は、2026-12-29 に、局面検索がモーダルだった時点で、`screens/mock-tauri.mjs` のデータで画面を操作して確認した。パネルでは確認していない
- ヒットを開けなかった場合は、パネルを閉じないで、理由を、開けなかったヒットの行に対応させて表示する。表示する条件と文は `docs/spec/screens/position-search.md` の「エラーの表示」に記載している
- 検索していない場合の文（「検索する局面がありません」）と、検索して0件であった場合の文を、別の文にする。利用者が、検索していないのか、0件であったのかを判断できるようにするためである。superseded で検索し直す処理は、この状態を表示しないための処理である。reopen では、現在のコードは、この状態を表示する（「次に実施する作業」の「決定する」）
- 検索を取り消す場合は、`cancelSearch` の後に `clearSearch` も呼び出す。`cancelSearch` だけでは、検索のセッションがヒットを保持するためである。2026-09-07 の測定では、10万件のヒットが17.6MBだった

## 次に実施する作業

### 決定する

- パネルが保持している検索を、`PositionSearchProvider` が破棄した場合（reopen）に、検索し直すか。推奨は、superseded と同じ処理で、検索し直すことである。現在の動作では、検索していないのに、一覧が0件の文を表示する。パネルを開いている間に、`PositionSearchProvider` が索引を開き直す操作があるかどうかは、この文書の作成では確認していない

### 画面で動作確認する

- 選択している行を、スクロールで、表示する範囲の外に移動して、元の位置に戻す。フォーカスの枠が、選択している行に表示されること（offscr）
- `↓` と `↑` で選択を移動する。フォーカスの枠が、選択している行に移動して、一覧が、選択している行を表示する位置にスクロールすること（arrow）
