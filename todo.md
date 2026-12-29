- breaking big modules like datacache and email parser into smaller modules
  - email parser seems good to create dedicated subfolder
  - datacache - breaking out labels from threads/messages into a new context maybe?
- don't display (0) unread count next to labels on >1
- remove "mark as unread" from threaddetail
- probably just merge return arrow and delete into thread header but that will require a little footwork since thread header is hidden when only one message
- figure out where to do thread label management, multiselect chips?
- i think consolidate all action buttons to upper header including label mgmt
- move header action toolbar to the right of [compose] button


Here are the weak spots across your Gmail API and cache code worth reviewing:

* **Forced inbox polling on an interval:** `pollInbox` calls `fetchThreads(currentPage, pageSize, true, true)` with `force = true`, bypassing cache hits and re-fetching thread lists plus batch thread headers on every interval tick even when nothing changed

* **Sequential token walking for distant pages:** Jumping ahead to a higher page number walks `threads.list` sequentially in a `while (tokens.length <= page)` loop to collect intermediate page tokens

* **Attachment maps overwritten per thread:** `processEmailAttachments` replaces `messageAttachments` and `inlineAttachments` with brand-new `Map` instances rather than merging across threads, which can drop attachments from previously opened threads

* **UI toasts inside low-level API fetches:** `gApiFetchJson` calls `toast.error(...)` directly inside the transport layer while also re-throwing errors, coupling raw API calls to UI notifications

* **Minimal `markThreadIdsAsRead` loop:** `markApiThreadIdsAsRead` runs sequential `markApiThreadAsRead` calls with a fixed 75ms pause rather than using batch modification or centralizing batch retries/handling