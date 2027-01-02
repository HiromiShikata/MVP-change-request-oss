# 下書きの既定モデルの評価

2026-12-27、ローカル Worker と D1 を、リモート Workers AI binding 付きで実行し、`@cf/meta/llama-3.3-70b-instruct-fp8-fast` を評価した。対象資料は公開 repository `HiromiShikata/npm-cli-github-issue-tower-defence-management` の README と CHANGELOG で、入力はその実際の issue である。

合格条件は、検索から送信までの flow がエラーなく完了し、要件・影響範囲・テスト観点・見積もりの 4 分類すべてに項目があり、引用した資料の節がすべて存在することとした。

| issue | 項目数 | 各分類の引用数 |
|---|---:|---|
| [CI] Default branch: Console UI CI failure | 4 | 1--2 |
| Classify worker spawns by the print flag instead of the request text | 4 | 各 4 |
| fix: fail instead of continuing with an empty result when the token list file or the process directory cannot be read | 4 | 各 5 |
| Stop reading command, author-list, destination and local-path settings from the Project README config | 4 | 各 5 |
| Make the Publish workflow on main release without the direct push to main that branch protection rejects | 4 | 各 2 |

5 件中 5 件が合格した。合格に必要な設定は `response_format` を `json_schema` にすること、資料抜粋を 16000 文字以内にすること、検索 turn を最大 3 回にすることだった。

項目ごとの引用の関連性、他モデルとの比較、Claude との比較は測定していない。CI failure の引用は inbound messages に関する README の節であり、その入力に対する関連性は低い。

既定モデルは Anthropic の Claude とし、`ANTHROPIC_API_KEY` が必要である。キーがない場合は下書きに失敗し、項目は手動で追加する。`DRAFTING_PROVIDER=workers-ai` を指定すると Workers AI に切り替わり、モデルは `WORKERS_AI_DRAFTING_MODEL` で設定する。

## 実物の model での実行記録

2026-12-27T21:34:24Z、コードは評価時点の main と同じ。ローカルの Worker と D1、リモートの Workers AI binding、モデル `@cf/meta/llama-3.3-70b-instruct-fp8-fast`。

改修依頼「Classify worker spawns by the print flag instead of the request text」の `POST /api/change-requests/{id}/draft` は 202、その後の状態は `reviewing`、項目は requirement、affected_scope、test_viewpoint、estimate の 4 件、引用は各 5 件で、引用先はすべて資料の節「npm-cli-github-issue-tower-defence-management / Inbound message operations」。Worker のログにエラー（`invalid tool input` を含む）はなかった。

以前の失敗（`Error: invalid tool input`、`src/adapter/drafting/draftingProposal.ts`）の原因は、`response_format` を JSON にした Workers AI が `response` を文字列ではなく解析済みの object で返すことで、文字列だけを受け付ける検証が拒んでいた。両方の形を受け付けることは `src/adapter/drafting/workersAiDraftingModel.test.ts` の「normalizes string and object responses into the same steps and JSON history」で固定している。

引用の関連性はこの入力でも低い（依頼の内容と違う節だけを引用した）。

## Default model change on this branch (no live run yet)

- The default Workers AI drafting model on this branch is `@cf/openai/gpt-oss-120b`, set by `WORKERS_AI_DRAFTING_MODEL` in `src/adapter/drafting/workersAiDraftingModel.ts`. It replaces `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, the default on main and the model of the run recorded above.
- Reason recorded in the branch: the pull request lists the default as requirement 5, among the drafting accuracy corrections found by testing real change requests. The branch history sets this default in commit 118f4ca ("fix(drafting): improve grouping and section retrieval accuracy"), after commit f1cd8bd had restored main's model.
- The branch records no measured comparison of the two models. The results above are for llama and do not show the accuracy of gpt-oss-120b. The live run of the two-call check with the new default is planned after the free Workers AI quota refills at 2027-01-02T00:00:00Z.
