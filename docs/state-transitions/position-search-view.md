# 状態遷移表: 局面検索の画面

対象は局面検索のモーダルである。コードは `src/features/position-search/ui/PositionSearchModal.tsx`、`src/features/position-search/ui/PositionSearchHitList.tsx`、`src/features/position-search/ui/PositionHitItem.tsx`、`src/features/position-search/model/useSearchSession.ts` である。モーダルは、選択しているヒット（`selectedHit`）と、開けなかったヒット（`refusedHit`）を保持する。`useSearchSession` は、検索の識別子（`requestId`）、検索の開始の結果を待っていること（`isLaunching`）、検索の開始の失敗（`launchError`）を保持する。ヒットと、検索の完了と失敗は `PositionSearchProvider`（`src/entities/search/model/provider.tsx`）が保持して、モーダルは `requestId` を指定して読み取る。`PositionSearchProvider` の中の処理と、Rust の索引の状態は、この表の対象ではない。索引の状態は `docs/state-transitions/search.md` に記載している。画面に表示する文は `docs/spec/screens/position-search.md` に記載している。

ヒットは、検索が完了する前に、分割して届く。検索中でヒットがある状態（L-strm）は、通常の状態である。この状態で行を操作できないと、利用者は、全部のヒットが届くまで操作できない。1つの行には、選択、ポインタを重ねた状態、フォーカスの3つが、別々に成立する。

確認する動作: ヒットが届いて一覧の順序が変わる間も、利用者が選択した行、Enter キーで開く行、フォーカスがある行が同じ行であり、破棄した検索の結果を表示しないか。

## 要約

- 組み合わせは119個である。「テストなし」のセルは7個である（L-closed×requery、L-closed×noquery、L-idle×requery、L-load×done、L-strm×done、L-strm×offscr、L-hits×offscr）。影響が最も大きいのは L-closed×requery である。モーダルのコンポーネントは、閉じている間もマウントしていて、盤の局面は1手ごとに変わる。閉じている間に検索しないことを検査するテストがない
- 「仕様なし」のセルは10個である。検索する局面がなくなった場合（noquery）の5個と、保持している検索が破棄された場合（reopen）の5個である
- 次に実施する作業は、作成するテストが5件、決定する事項が2件、画面で動作確認する事項が2件である

## 状態

| ID       | 名前                         | 条件式                                | 値を設定する箇所         |
| -------- | ---------------------------- | ------------------------------------- | ------------------------ |
| L-closed | モーダルを閉じている         | `isOpen` が偽                         | `useURLParams`           |
| L-idle   | 検索していない               | 検索を開始していない                  | `useSearchSession`       |
| L-load   | 検索中で、ヒットがない       | `isSearching` が真で、ヒットが0件     | `useSearchSession`       |
| L-strm   | 検索中で、ヒットがある       | `isSearching` が真で、ヒットが1件以上 | `PositionSearchProvider` |
| L-hits   | 完了して、ヒットがある       | 検索中でも失敗でもなく、1件以上       | `PositionSearchProvider` |
| L-empty  | 検索中ではなく、ヒットがない | 検索中でも失敗でもなく、0件           | `PositionSearchProvider` |
| L-err    | 失敗                         | `error` が `null` ではない            | `useSearchSession`       |

- `isOpen` は `params.modal === "position-search"` である。偽の間は、モーダルは何もレンダーしない。モーダルのコンポーネントは、`src/pages/AppModalLayer.tsx` が、`isOpen` の値に関係なくレンダーする。コンポーネントをマウントしていない場合も、L-closed に含める
- 検索する局面（`queryKey`）は `params.sfen ?? currentSfen ?? null` である。L-idle の「検索を開始していない」は、モーダルを開いた後に、`useSearchSession` が `searchPosition` を呼び出していないことである。モーダルを開いた時点で、`queryKey` が `null` の場合だけ成立する
- `isSearching` は `isLaunching || isSearchingRequest(requestId)` である。`isLaunching` は、`searchPosition` を呼び出してから、その結果が届くまで真である。`isSearchingRequest` は、`requestId` のセッションがあり、セッションが完了していない間、真を返す
- `error` は `launchError ?? session?.error ?? null` である。`error` が `null` ではない間は、`isSearching` は偽である。`launchError` を設定する処理は `isLaunching` を偽にする。セッションの `error` を設定する処理（reducer の `search_error`）は、セッションを完了にする
- ヒットは、`getHitsByRequestId(requestId)` が返す配列（`hits`）である。一覧に表示する順序は `useOrderedPositionHits` が決定する（`docs/spec/screens/position-search.md` の「並び順」）
- 選択している行の番号（`activeIndex`）は、state ではなく、`orderedHits.indexOf(selectedHit)` で計算する。`selectedHit` が `null` の場合と、一覧にない場合は、0（先頭の行）である。ヒットが1件以上ある間は、必ず1行を選択している
- `refusedHit` は、開けなかったヒットのキー（`hitKey`）と、理由である。選択している行のキーが、このキーと一致する間だけ、一覧の上に理由を表示する（`docs/spec/screens/position-search.md` の「エラーの表示」）
- 行の表示は、3つの条件で決まる。選択している行は、選択の背景色で表示する。ポインタを重ねた場合の背景色は、選択していない行だけに適用する（`:hover:not(.pos-hit--active)`）。フォーカスの枠は `:focus-visible` で表示して、背景色を変更しない。`tabIndex` は、選択している行だけが0で、他の行は-1である。選択している行は、レンダーの後に、フォーカスを受け取る（`PositionHitItem` のエフェクト）
- 索引の状態（`indexHealth`）と、検索の間に索引が変わったこと（`isStale`）は、この表の状態とは別に判定する。ステータスバーと、L-empty の文に表示する（`docs/spec/screens/position-search.md` の「ステータスバー」と「一覧に表示する文」）

## イベント

| ID         | 名前                                 | 発生元                    |
| ---------- | ------------------------------------ | ------------------------- |
| chunk      | ヒットが届く                         | `PositionSearchProvider`  |
| done       | 検索が完了する                       | `PositionSearchProvider`  |
| fail       | 検索が失敗する                       | `searchPosition` と Rust  |
| requery    | 検索する局面が、別の局面に変わる     | `queryKey`                |
| close      | モーダルを閉じる                     | `closeModal`              |
| click      | 行をクリックする                     | 利用者の操作              |
| dblclick   | 選択している行を、続けてクリックする | 利用者の操作              |
| arrow      | 選択を移動するキー                   | 利用者の操作              |
| enter      | Enter キー                           | 利用者の操作              |
| offscr     | 選択している行が DOM からなくなる    | `VirtualList`             |
| open       | モーダルを開く                       | URL の `modal`            |
| noquery    | 検索する局面がなくなる               | `queryKey`                |
| started    | 検索の開始が受け付けられる           | `searchPosition` の戻り値 |
| superseded | 検索の開始が受け付けられない         | `searchPosition` の戻り値 |
| late       | 破棄した開始の結果が届く             | `searchPosition` の戻り値 |
| reopen     | 保持している検索が破棄される         | `PositionSearchProvider`  |
| unmount    | コンポーネントをアンマウントする     | React                     |

- chunk、done、fail は、モーダルが保持している `requestId` の検索の結果である。モーダルは、`PositionSearchProvider` の値を読み取るだけで、処理を実行しない
- chunk は、Rust が発行するイベントそのものではない。`PositionSearchProvider` は、Rust から届いたヒットを、50ミリ秒（`CHUNK_FLUSH_MS`。`src/entities/search/model/chunkBuffer.ts`）ごとにまとめて、state に追加する。done と fail では、まとめている途中のヒットを先に追加する。この表からテストを作成する場合は、Rust のイベントを1つ発行しても、時間を進めるまで行が表示されない
- fail は2種類ある。検索の開始の失敗は、`searchPosition` が例外を発生させた場合で、started の前に発生する。セッションの失敗は、Rust が検索の失敗のイベントを発行した場合で、started の後に発生する。Rust（`src-tauri/src/search/query_service.rs` の `run_search`）が失敗のイベントを発行するのは、ヒットのイベントを発行する前だけである
- requery は、`queryKey` が、`null` ではない、前と異なる値に変わることである。noquery は、`queryKey` が `null` になることである。URL に `sfen` がなく、盤に表示している局面（`currentSfen`）がなくなった場合に発生する
- close は、Escape キー、モーダルの外側のクリック、ヒットを開いた後の `closeModal` で発生する。どれも、URL の `modal` を変更して、`isOpen` を偽にする
- click と dblclick は、行の `onClick` が、クリックの回数（`MouseEvent` の `detail`）と、その行を選択しているかどうかで判定する。回数が2以上で、その行を選択している場合が dblclick である。その他の場合は click である
- arrow は、`↓` と `↑`、割り当てを変更できる操作（`positionSearch.nextHit`、`positionSearch.previousHit`。割り当ての初期値は `j` と `k`）である。`↓`、`↑`、Enter キーは、修飾キーを同時に押した場合は処理しない（`isUnmodified`）
- offscr は、利用者の操作ではない。`VirtualList` は、表示する範囲の外の行を、DOM から削除する
- started、superseded と、検索の開始の失敗は、最後に実行した開始の結果である。late は、結果が届く前に破棄した開始の結果である。`useSearchSession` は、開始の番号（`launchSeqRef`）で、2つを区別する。開始を破棄するイベントは、requery、close、unmount、superseded である
- superseded は、`PositionSearchProvider` の `searchPosition` が返す。識別子が届く前に、`PositionSearchProvider` が索引を開き直した場合である
- reopen は、モーダルが `requestId` を保持している間に、`PositionSearchProvider` が索引を開き直すことである。`PositionSearchProvider` は、索引を開き直す場合（`openProject`）に、全部のセッションを破棄する（reducer の `open_start`）。モーダルが `requestId` を保持する前（started の前）に開き直した場合は、開始の結果が superseded になる
- unmount は、`useSearchSession` のエフェクトのクリーンアップを実行する
- 条件が成立しなくなるイベントは、noquery、offscr、reopen と、選択しているヒットが一覧からなくなる chunk である。値を変更しない再初期化は、close の後の open、unmount の後の open、superseded の後の開始である。処理の途中での利用者の操作は、L-load と L-strm での click、dblclick、enter、arrow、close と、requery である。処理の失敗は、fail、superseded と、dblclick と enter でヒットを開けなかった場合である

## 遷移

テストは、ファイルの名前を記載していない場合は、`src/features/position-search/ui/__tests__/PositionSearchModal.test.tsx` にある。このファイルのテストは、`usePositionSearch` をモックに置き換えている。モックは、`isSearchingRequest` が常に偽を返して、`requestId` がある間は、完了したセッションと、ヒットを返す。このファイルのテストが検査するのは、started で L-hits に遷移する場合だけである。L-strm、started の後の L-load、L-empty、セッションの失敗は検査しない。`PositionSearchHitList.test.tsx` は、同じディレクトリにあり、一覧だけをレンダーする。

### 全部の状態

- late: 開始が受け付けられていた場合は、その検索を取り消して（`cancelSearch`）、結果を破棄する（`clearSearch`）。受け付けられなかった場合と、失敗した場合は、何も実行しない。状態を変更しない
  - テスト: 「捨てた起動が解決しても、走っている起動は「検索中」のまま」「捨てた起動が失敗しても、走っている起動にエラーは出ない」「rid が分かる前に unmount されても、解決した側が取り下げて捨てる」。L-load と L-closed で検査する。取り消しと破棄の呼び出しは、L-closed のテストだけが検査する
- unmount: 保持している検索（`inFlightRidRef`）があれば、取り消して、結果を破棄する。開始の番号を進めるので、届いていない開始の結果は late になる。L-closed に遷移する。L-closed では、保持している検索がないので、取り消しを呼び出さない
  - テスト: 「モーダルを unmount するとき、進行中の検索を取り下げたうえで結果も捨てる」「閉じた後に unmount されても、同じ検索を2度は取り下げない」「unmount して張り直されても、「検索中…」で固まらない」

### L-closed（モーダルを閉じている）

- open: `queryKey` が `null` の場合は、検索しないで、L-idle に遷移する。`null` ではない場合は、`searchPosition` を呼び出して、L-load に遷移する。引数は、局面が `queryKey`、`consistency` が `"BestEffort"`、`chunkSize` が300である。選択しているヒットと、開けなかったヒットは `null` である
  - テスト: 「検索する局面が無ければ検索を立てず、「待機中」のまま」「局面を渡されたら局面と区切りの大きさを添えて検索する」「局面を渡されたら、盤の現在局面より渡された局面を検索する」「局面を渡されなければ、盤の現在局面を検索する」
- requery、noquery: 検索しない。状態を変更しない。テストなし
- close: 発生しない
- chunk、done、fail、started、superseded、reopen: 発生しない。モーダルを閉じる処理が、`requestId` を `null` にして、開始の番号を進める。閉じた後に届く開始の結果は late である
- click、dblclick、enter、arrow、offscr: 発生しない。モーダルをレンダーしていない

### L-idle、L-load、L-strm、L-hits、L-empty、L-err（モーダルを開いている状態）

- open: 発生しない
- close: 保持している検索があれば、取り消して、結果を破棄する。`requestId` と `launchError` を `null` に、`isLaunching` を偽にする。選択しているヒットと、開けなかったヒットを `null` にする。L-closed に遷移する。開き直すと、同じ局面でも、検索し直す
  - テスト: 「閉じたら取り下げて捨て、開き直すと断りの無い状態から検索し直す」。L-hits から検査する。started の前の L-load で閉じた場合は検査していない。アンマウントの場合は、「rid が分かる前に unmount されても、解決した側が取り下げて捨てる」が検査する

### L-idle（検索していない）

- requery: L-closed の open と同じ引数で `searchPosition` を呼び出して、L-load に遷移する。テストなし
- noquery: 発生しない
- chunk、done、fail、started、superseded、reopen: 発生しない。検索を開始していない

### L-idle、L-load、L-empty、L-err（行がない状態）

- click、dblclick、offscr: 発生しない。行がない
- enter、arrow: 選択しているヒットがないので、何も実行しない。状態を変更しない
  - テスト: 「要求が立つまでヒットは1件も無く、Enter は何もしない」。started の前の L-load で、Enter キーだけを検査する

### L-load、L-strm、L-hits、L-empty、L-err（検索を開始した後の状態）

- requery: 保持している検索があれば、取り消して、結果を破棄する。選択しているヒットと、開けなかったヒットを `null` にする。新しい局面で `searchPosition` を呼び出して、L-load に遷移する。`queryKey` が、最後に検索した局面（`lastQueryKeyRef`）と同じ場合は、何も実行しない。noquery の後に、同じ局面に戻った場合である
  - テスト: 「局面が変わったら前の検索を取り下げて捨て、断りも消す」。L-hits から検査する。L-strm からの requery は検査していない。started の前の L-load からの requery は、「捨てた起動が解決しても、走っている起動は「検索中」のまま」が実行する。noquery の後に同じ局面に戻る場合は検査していない
- noquery: 仕様なし。現在の動作では、検索を取り消さないで、ヒットと選択を保持する。状態を変更しない。ヒットが0件の間は、一覧の文が「検索する局面がありません」に変わる。ステータスバーの文は変わらない
  - テスト: 「検索した後に局面が無くなったら、検索を立て直さない」。L-hits から、検索し直さないことだけを検査する
- reopen: 仕様なし。現在の動作では、`requestId` のセッションがなくなるので、ヒットが0件になり、`isSearching` が偽に、`error` が `null` になる。L-empty に遷移して、一覧は0件の文を、ステータスバーは「待機中」を表示する。`lastQueryKeyRef` が `queryKey` と同じなので、検索し直さない。L-load では、started の後だけ発生する。L-err では、セッションの失敗の場合だけ発生する。L-empty では、状態は変わらないで、ステータスバーの文が「完了」から「待機中」に変わる

### L-load（検索中で、ヒットがない）

- started: `requestId` を保持して、`isLaunching` を偽にする。遷移先は、その時点のセッションで決まる。セッションが完了していなくて、ヒットがない場合は、L-load のままである。ヒットがある場合は L-strm に、完了していてヒットがある場合は L-hits に、完了していてヒットがない場合は L-empty に、失敗している場合は L-err に遷移する
  - テスト: 「起動が解決するまでは「検索中…」、届いて終われば「完了」」。L-hits に遷移する場合だけを検査する
- superseded: `lastQueryKeyRef` を `null` にして、同じ局面で `searchPosition` を呼び出す。L-load のままである。先に noquery が発生していた場合は、検索する局面がないので呼び出さない。局面が `null` ではない値に戻るまで、`isLaunching` は真のままで、ステータスバーは「検索中…」のままになる
  - テスト: 「受け付けられなかった検索は、rid を採用せず撃ち直せる状態に戻る」
- chunk: 行を表示して、先頭の行を選択する。選択した行が、フォーカスを受け取る。L-strm に遷移する
  - テスト: `PositionSearchHitList.test.tsx` の「検索中でも、届いたヒットは選べる」「選択している行が焦点を持つ」。一覧だけをレンダーするテストである。モーダルが L-load から L-strm に遷移することは検査していない
- done: L-empty に遷移する。一覧は、索引の状態に対応する0件の文を表示する（`docs/spec/screens/position-search.md` の「一覧に表示する文」）。テストなし
- fail: 検索の開始の失敗では、失敗の文を `launchError` に格納して、`isLaunching` を偽にする。セッションの失敗では、モーダルは処理を実行しない。どちらも L-err に遷移して、一覧とステータスバーに失敗を表示する
  - テスト: 「起動が失敗したら「エラー」と理由を出す」。セッションの失敗は検査していない

### L-strm（検索中で、ヒットがある）

- chunk: 一覧にヒットを追加して、並べ直す。選択しているヒットは、番号が変わっても、選択したままである。開けなかった理由の表示も、開けなかったヒットの行に対応したままである。利用者が行を選択していない場合（`selectedHit` が `null`）と、選択しているヒットが一覧からなくなった場合は、先頭の行を選択する。L-strm のままである
  - テスト: 「チャンクが届いて並び替わっても、断りは押した行に付いたまま」「選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない」「並び替えで選択行の添字が動いても、途中で別の行が選ばれない」「選んだ行の実体が届き直して見失ったら、先頭の行を開く」。モックを使用するので、`isSearching` が偽の状態で検査する
- done: L-hits に遷移する。行と選択は変わらない。テストなし
- fail: 発生しない。Rust は、ヒットのイベントを発行した後に、失敗のイベントを発行しない。`PositionSearchHitList` は、ヒットがある状態で `error` を受け取った場合に、行を残して、一覧の上に「途中で失敗したので、これで全部とは限りません」と失敗の文を表示する処理を保持している
- started、superseded: 発生しない。`requestId` を保持した後である

### L-strm、L-hits（行がある状態）

- click: クリックした行のヒットを選択する。ヒットを開かない。選択した行が、フォーカスを受け取る。開けなかった理由は、別の行を選択している間は表示しない。状態を変更しない
  - テスト: `PositionSearchHitList.test.tsx` の「検索中でも、届いたヒットは選べる」「1打目では開かない」「1打目と別の行に落ちた2打目では開かない（車輪で送ってから押した行）」
- dblclick、enter: 選択しているヒットを開く（`accept`）。索引がヒットの棋譜のパスを返さない場合は、理由（`no-path`）を `refusedHit` に格納して、モーダルを閉じない。パスがある場合は、`startNavigationToHit` を呼び出す。移動を開始できた場合は、`closeModal` を呼び出す（close が発生する）。開始できなかった場合は、理由（`not-in-tree` または `tree-unavailable`）を `refusedHit` に格納して、モーダルを閉じない。モーダルを閉じない場合は、状態を変更しない
  - テスト: 「移動できたら閉じる」「ツリーに無くて移動できなければ、閉じずにその場で断る」「索引にパスが無いヒットは、閉じずに別の断りを出す（移動は試みない）」「ツリーをまだ読めていなければ、警告の tier で断る」と、`PositionSearchHitList.test.tsx` の「2打とも同じ行なら開く」「3打目でも、直前の打鍵と同じ行なら開く」。Enter キーが、フォーカスがある行ではなく、選択している行を開くことは、2つの行が異なる状態では検査していない
- arrow: 選択を、次の行または前の行に移動する。一覧の端では移動しない。選択した行が、フォーカスを受け取る。一覧は、選択した行を表示する位置にスクロールする（`followIndex`）。移動した方向を記録して、続きの手を先に読み込む行の決定に使用する。開けなかった理由は、別の行を選択している間は表示しない。状態を変更しない
  - テスト: 「j と k、↓ と ↑ で選択が動き、端では止まる」「別のヒットを選び直したら断りは引っ込む」「先読みするのは直前に動いた向きの次の行」。フォーカスの移動と、スクロールは検査していない
- offscr: 行のエフェクトのクリーンアップが、フォーカスを一覧の要素（`role="listbox"`）に移動する。行が DOM に戻ると、行がフォーカスを受け取る。選択は変わらない。テストなし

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
6. モーダルが表示するヒットは、最後に開始した検索のヒットだけである。モーダルは、`requestId` を指定してヒットを読み取り、破棄した開始の結果が届いた場合は、その検索を取り消して破棄する

- `searchPosition` とイベントの名前は、`entities/search` の `index.ts` から export しない。`PositionSearchProvider` を使用しない検索は、破棄した検索の結果を除く処理を経由しないためである

## 設計の判断

- 選択しているヒットは、オブジェクトの参照で保持して、開けなかったヒットは、キー（`hitKey`）で保持する。chunk が届くと一覧の順序が変わるので、選択している行を、番号では追跡できない。`PositionSearchProvider` は、届いたヒットのオブジェクトをそのまま保持するので、`orderedHits.indexOf(selectedHit)` で、同じヒットを検索できる。キーを使用するのは、レンダーの後も保持する対象（開けなかったヒット）だけである。選択の追跡にキーを使用すると、選択した行までの全部のヒットのキーを作成することになる。テストは「選んだ行が末尾へ動いても、追従は件数ぶんの鍵を組まない」である
- 選択について state に保持するのは、`selectedHit` だけである。番号を state に保持しない。番号も保持すると、並べ直した後の1回のレンダーで、利用者が選択していない行を、選択している行として表示する。テストは「並び替えで選択行の添字が動いても、途中で別の行が選ばれない」である
- フォーカスは、選択に合わせる。独立した状態にしない。2つが別の行にあると、Enter キーで開く行（選択している行）と、フォーカスの枠がある行が異なる。モーダルを開いた直後は、行がなく、フォーカスは `Modal` の要素にある。この要素は、キーを処理する要素（`onKeyDown` を指定した `section`）の外側にあるので、`↓`、`↑`、Enter キーは処理されない。最初のヒットが届いた時点で、先頭の行がフォーカスを受け取り、キーを処理できる状態になる
- dblclick は、ブラウザの `dblclick` イベントを使用しないで、`click` イベントのクリックの回数と、選択している行で判定する。理由は `docs/spec/screens/position-search.md` の「操作と結果」に記載している
- 検索中も、行を操作できる。理由は `docs/spec/screens/position-search.md` の「操作と結果」に記載している
- offscr では、フォーカスを一覧の要素に移動する。移動しない場合は、フォーカスが `<body>` に移動して、`Modal` がフォーカスを戻す処理が、選択していない行にフォーカスを移動する。移動しない場合の動作は、この文書の作成では確認していない
- ヒットを開けなかった場合は、モーダルを閉じないで、理由を、開けなかったヒットの行に対応させて表示する。表示する条件と文は `docs/spec/screens/position-search.md` の「エラーの表示」に記載している
- 検索していない場合の文（「検索する局面がありません」）と、検索して0件であった場合の文を、別の文にする。ステータスバーが「待機中」を表示している間に、一覧が0件の文を表示すると、利用者は、検索していないのか、0件であったのかを判断できない。superseded で検索し直す処理は、この状態を表示しないための処理である。reopen では、現在のコードは、この状態を表示する（「次に実施する作業」の「決定する」）
- 検索を取り消す場合は、`cancelSearch` の後に `clearSearch` も呼び出す。`cancelSearch` だけでは、検索のセッションがヒットを保持するためである。2026-09-07 の測定では、10万件のヒットが17.6MBだった

## 次に実施する作業

### テストを作成する

- 「L-closed×requery: モーダルを閉じている間に、検索する局面が変わっても、検索しない」。L-closed×noquery も、このテストで検査する
- 「L-idle×requery: 検索する局面がない状態で開いた後に、局面が届くと、検索を開始する」
- 「L-load×done: ヒットが0件で完了すると、「完了」と、0件の文を表示する」。`usePositionSearch` のモックが、完了していないセッションを返せるようにする
- 「L-strm×done: ヒットが届いた後に完了すると、行と選択を保持して、「完了」を表示する」。同じモックで、L-load から L-strm への遷移（L-load×chunk）も検査する
- 「L-strm×requery: 検索中に局面が変わると、前の検索を取り消して、届いているヒットを破棄する」。同じモックで検査する
- L-strm×offscr と L-hits×offscr のテストは作成しない。テストの環境（happy-dom）は、レイアウトを計算しないので、`VirtualList` が行を DOM から削除しない。「画面で動作確認する」で確認する

### 決定する

- 検索する局面がなくなった場合（noquery）に、実行中の検索と、表示しているヒットを破棄するか。推奨は、検索を取り消して、ヒットを破棄して、L-idle に遷移することである。現在の動作では、ヒットが0件の間、一覧の文（「検索する局面がありません」）と、ステータスバーの文（「検索中…」または「完了」）が一致しない。noquery の後に superseded が届いた場合は、ステータスバーが「検索中…」のままになる
- モーダルが保持している検索を、`PositionSearchProvider` が破棄した場合（reopen）に、検索し直すか。推奨は、superseded と同じ処理で、検索し直すことである。現在の動作では、検索していないのに、一覧が0件の文を表示して、ステータスバーが「待機中」を表示する。モーダルを開いている間に、`PositionSearchProvider` が索引を開き直す操作があるかどうかは、この文書の作成では確認していない

### 画面で動作確認する

- 選択している行を、スクロールで、表示する範囲の外に移動して、元の位置に戻す。フォーカスの枠が、選択している行に表示されること（offscr）
- `↓` と `↑` で選択を移動する。フォーカスの枠が、選択している行に移動して、一覧が、選択している行を表示する位置にスクロールすること（arrow）
