# Google verification for the YouTube permission

Nothing has been submitted. Project `white-dispatch-302020`, account: the DALILACOM Google account.
Requirements read on 2026-12-17: [verification requirements](https://support.google.com/cloud/answer/13464321), [sensitive scopes](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), [brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification), [YouTube developer policies](https://developers.google.com/youtube/terms/developer-policies).

## State

| Requirement | State |
| --- | --- |
| Site ownership in Search Console, same account as the project | done 2026-12-17 (`public/google1658524f6435b7e4.html`, never delete it) |
| Permission revoked and data deleted when a channel is removed or access is withdrawn at Google | done (`youtubePoll.service.ts`) |
| Comments deleted after 30 days | done |
| Comments only go to AI providers that do not train on them | done (`NO_TRAINING_IDS` in `ai.service.ts`) |
| Limited Use sentence, YouTube terms in our terms, badge and AI on our consent page, YouTube on the about page | done 2026-12-17, approved by the owner (`legal-drafts/google-verification-texts-2026-12.md`) |
| App logo at Google | orange one saved 2026-12-17 (`brand-kit/logo/google-app-logo-480.png`); locked while a review runs |
| Home page at Google | `https://dalilacom.com/about.html` since 2026-12-17: it describes the app and links the policy, the front page does not |
| `youtube.force-ssl` declared under Data Access | done 2026-12-18, saved without the explanation and the video; nothing submitted |
| Branding verified and published | done 2026-12-18: Google shows "verified and is being shown to users" |
| Demo video | to record, after the texts and the logo |

## Order

1. Publish the four texts (done). 2. Logo and home page at Google (done), branding verified and published (done 2026-12-18). 3. Declare the scope (done 2026-12-18). 4. Record the video, upload it unlisted. 5. Owner reads everything, then submit. 6. After approval: `YOUTUBE_PUBLIC_ACCESS=true` in Render.

## Answers for the form

**Scope:** `https://www.googleapis.com/auth/youtube.force-ssl`

**The form has one box, at most 1000 characters (seen 2026-12-18). Paste this:**

> Dalilacom is a platform for small businesses. Its auto-responder answers comments customers leave on a business's channels. The owner connects their own YouTube channel and agrees on our consent page before anything starts. We call only: channels.list (show which channel is connected), playlistItems.list (choose videos for a reply rule), commentThreads.list (read new comments on the owner's videos), comments.insert (post the reply the owner wrote, or a smart reply they switched on) and comments.setModerationStatus (hide comments with words the owner listed). Owners see every comment and reply, can pause rules, and can disconnect with one button, which revokes the token and deletes stored data. Comments are deleted after 30 days. We never upload, edit or delete videos or use the data for ads. youtube.readonly is not enough: it can read comments but cannot reply or hide them. comments.insert and comments.setModerationStatus require youtube.force-ssl, the only YouTube scope we request.

The longer answers below are for e-mail questions from the reviewer.

**How will the scope be used?**

> Dalilacom is a platform for small businesses. Its auto-responder answers the questions customers leave on a business's channels. A business owner who also has a YouTube channel can connect it under Auto-responder > Channels. After Google's consent screen, Dalilacom shows its own page that names the channel and states exactly what will happen; nothing is connected until the owner presses "I agree".
>
> With the scope we call only these methods, on the owner's own channel: channels.list (to show which channel is being connected), playlistItems.list (so the owner can choose which videos a reply rule applies to), commentThreads.list (to read new comments on the owner's videos), comments.insert (to post the reply the owner wrote in their rule, or a smart reply the owner switched on), and comments.setModerationStatus (to hide comments containing words the owner listed).
>
> Replies are sent once per comment, only to new comments, and at most 40 a day per channel. The owner sees every comment and reply in their inbox, can edit or pause rules at any time, and can disconnect the channel with one button, which revokes the token and deletes the stored data at once. Comments and replies are deleted after 30 days. We do not upload, edit or delete videos, and we do not use the data for advertising.

**Why is a narrower scope not enough?**

> youtube.readonly can read comments but cannot post replies or hide comments, which is the purpose of the feature. comments.insert and comments.setModerationStatus require youtube.force-ssl. We request this single YouTube scope and no other.

## Demo video (about 3 minutes, interface in English, unlisted on YouTube)

Record the whole browser window so that the address bar is visible.

1. `https://dalilacom.com/about.html`: name, logo, auto-responder section, privacy link.
2. Sign in to Dalilacom, open Auto-responder > Channels, press connect under YouTube.
3. Google's screen: language at the bottom left set to **English**. Open the address bar so `client_id=` can be read. Show the app name and the requested permission in full, then allow. (The owner does the sign-in and consent.)
4. Dalilacom's own consent page: channel name, what will be posted, the free-plan line, the AI line. Press "I agree".
5. Rules: create a rule with a reply, limited to one video.
6. The video on YouTube: a viewer account writes a comment. About 2 minutes later the reply is there. Cut the wait.
7. Inbox: the comment and its reply. Then the list of words to hide: one comment is hidden.
8. Channels > delete: the connection is gone. Reconnect the channel after filming, and check its three rules.

Google's form (2026-12-18) also says: the "unverified app" screen appears and must be shown in the video; every OAuth client of the project must be in it (there is one, "Dalilacom web"); do not ask ordinary users for the scope before approval (ours is admins only).

Captions in English on each step. No passwords, private e-mail addresses or other people's data in the picture.
