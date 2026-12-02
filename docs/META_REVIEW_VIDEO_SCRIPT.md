# Meta App Review video: shot list and on-screen captions

Target length: about 5 minutes. One continuous recording. English everywhere (site, Facebook, captions).
Permissions shown (all seven of the submission): `pages_show_list`, `pages_manage_metadata`, `pages_messaging`,
`pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `business_management`.
(`public_profile` is granted automatically and needs no scene.) Instagram permissions are not part of this submission.

Rehearsed on the live site on 2026-12-02 without recording: connect, message reply, comment reply, private reply and comment hiding all worked (the hidden comment stays visible to its author and is missing from the Page's comment list in Business Suite). The wording of the
Facebook dialog and the "Pages owned by your business portfolio" screen has not been seen in English yet: look at them once before recording.

## Before recording (about 15 minutes)

1. Facebook language: facebook.com, Settings, Language and region, set **English (US)** (set it back afterwards).
2. Remove the old consent so the full permission screen appears: facebook.com/settings?tab=business_tools, press **Remove** on the app **Dalilacom** (not "Dalilacom Responder").
3. Use a **private window** (Ctrl+Shift+N) so Chrome autofill shows nothing from earlier tests. Close every other tab.
4. dalilacom.com/app/ in English: Account menu, Language, English. Sign in as the merchant (Anas Abdulaziz). The Auto-responder must have **no channel and no rule**: delete the connection and any test rules (for example "Full test: all options"). Empty the Inbox.
5. The connected Page must be **owned by the business portfolio** (the Page "منصة دليلكم Dalilacom" is, checked 2026-12-02), so the portfolio screen has something to show.
6. Customer: a **different** Facebook account (the test user Petar Michael, who has the Tester role on the app) on a phone or second browser, ready on the Page's Messenger chat. Never the merchant's own account.
7. Pick one recent post on the Page for the comment scene and keep its Facebook page open on the customer's side.
8. Do not use the word `experience` (or Arabic `تجربة`) in test texts: the AI reads it as a complaint.
9. Windows screen recorder (Win+Alt+R). Record the browser window only. No passwords on screen.

## Scenes (caption in quotes: type it as a text overlay or read it)

| Time | What you do | Caption |
|---|---|---|
| 0:00 | Open dalilacom.com/app/, show you are signed in | "Dalilacom is a business directory. Shop owners can connect their own Facebook Page to an auto-responder." |
| 0:15 | Auto-responder, tab **Channels** | "The merchant opens Channels." |
| 0:20 | Press **Connect with a Facebook account (easiest)** | "The merchant logs in with Facebook." |
| 0:30 | Facebook dialog: choose **Only current Pages**, tick the shop Page, Continue. **Stop 8 seconds on the review screen** so every permission is readable | "The merchant chooses which Page to share. Dalilacom asks for these permissions: list the Pages (pages_show_list), read the Page and its posts (pages_read_engagement), subscribe the Page to our webhook (pages_manage_metadata), read and answer its messages (pages_messaging), read comments on its posts (pages_read_user_content), reply to comments (pages_manage_engagement), and list the Pages of the owner's business portfolio (business_management)." |
| 1:10 | Back on dalilacom.com, the next screen lists the Pages. **Stop 5 seconds on the section "Pages owned by your business portfolio"**, then press the connect button under the Page name | "Pages owned through a business portfolio are listed with business_management. We only read the list." |
| 1:30 | **My connections** shows the Page name and Running | "The Page is connected. We store only a Page token, encrypted." |
| 1:40 | Tab **Rules**, create: name `Price question`, keywords `price`, reply `Our prices start at 5 dollars.` In the private message field write `Hi {name}, we sent you the details here.` Press **Add rule** | "The merchant writes a rule: when someone writes 'price', answer with this text, and send one private message to people who comment." |
| 2:10 | In the same form press **Load my posts**. Show the posts list for 4 seconds. Do not tick any post | "The merchant can limit a rule to chosen posts. The posts come from pages_read_engagement." |
| 2:25 | Tab **Status**, in the box "Hide comments that contain these words" write `spamword` and save | "The merchant can list words; a comment containing one is hidden (pages_manage_engagement)." |
| 2:40 | Switch to the customer (other account): open the Page chat and send `price` | "A customer writes to the Page on Messenger." |
| 3:00 | Show the automatic reply arriving in the customer's Messenger | "The reply is sent in the same Messenger conversation (pages_messaging)." |
| 3:15 | Still as the customer: comment `price` under the chosen post, show the reply under the comment, then the private message in Messenger | "A person comments on a post. We read the comment (pages_read_user_content) and answer under it (pages_manage_engagement), and send the one private reply (pages_messaging)." |
| 3:50 | As the customer, comment `spamword` under the same post. The customer still sees their own comment (Facebook shows a hidden comment to its author), so **switch to the merchant**: Meta Business Suite, Inbox, Facebook comments, open the post. The `spamword` comment is missing from the list while the other comments are there | "A comment with a listed word is hidden from the Page's comments (pages_manage_engagement)." |
| 4:05 | Back on dalilacom.com, tab **Inbox** | "The merchant sees every conversation in the Inbox: the messages, the comment and the replies sent." |
| 4:20 | Tab **Channels**, press **Delete** on the connection, confirm | "The merchant can disconnect any time; the Page is unsubscribed (pages_manage_metadata) and its conversations are deleted." |
| 4:35 | Open dalilacom.com/privacy.html and /data-deletion.html for 3 seconds each | "Privacy policy and data deletion instructions." |
| 4:45 | End | "We only read and answer messages and comments sent to the connected Page. We never message anyone who has not written or commented first." |

## After recording

- Watch it once without sound: every permission screen must be readable at 100% zoom.
- Check the comment-hiding scene did what the caption says. If it did not show clearly, record that scene again or cut the caption: do not claim what the video does not show.
- Put the Facebook language back to Arabic if you want, and the consent will have to be given again for the next real test.
- Credentials for the reviewer go only in the dashboard's reviewer-notes field (never in this repository).
- Delete the test rules and the test comments from the Page afterwards.
