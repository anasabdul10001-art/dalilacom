# Meta App Review: texts to paste (messaging)

Prepared 2026-11-28 from the code. `META_APP_REVIEW.md` stays the background document; where the two differ, check this one.

## Decide before submitting

The older plan asks for three permissions. The code no longer does that: `metaScopes()` in
`src/services/metaOAuth.service.ts` adds `pages_read_engagement`, `pages_manage_engagement` and `pages_read_user_content`
to **every** login (commit `832034e`, 2026-11-15). The login dialog therefore asks for six permissions.

| Option | Request | Needs |
|---|---|---|
| A: messages and comments | blocks 1 to 6 | Comment replies tested on the live site and shown in the video. No code change. |
| B: messages first | blocks 1 to 4 | A code change so only admins are asked for the two comment permissions (blocks 5 and 6). `pages_read_engagement` stays, because linking a Page needs it. |

The dashboard draft also lists `business_management`. A search of `src/` found no mention of it. Remove it from the request,
unless the dashboard says another requested permission depends on it. `public_profile` is granted automatically.

## App description

DALILACOM (dalilacom.com) is a business platform with a website and an Android app. One of its services is the
Auto-responder. A business owner connects their own Facebook Page, writes reply rules, and the Auto-responder answers
customers who write to that Page. A reply is either a fixed text the owner wrote or a text written by AI from information
about the business. The owner sees the conversations in an inbox and can answer by hand. The owner can pause or delete the
connection at any time.

## Permission texts

### 1. pages_show_list

After a business owner logs in with Facebook, we use pages_show_list to get the Pages they manage, so the owner can choose
which Page to connect to the Auto-responder. We connect only the Page the owner chooses. Without this permission the owner
could not pick a Page and would have to copy IDs and access tokens by hand.

### 2. pages_manage_metadata

We use pages_manage_metadata to subscribe the Page chosen by the owner to our webhook, so that we are notified when
activity arrives on that Page and can reply in time. When the owner deletes the connection, we use the same permission to
unsubscribe the Page. We do not change any Page settings.

### 3. pages_messaging

We use pages_messaging to receive the messages customers send to the connected Page and to send the reply in the same
Messenger conversation. The reply comes from a rule the owner wrote, from the AI fallback the owner turned on, or from the
owner typing in our inbox. We reply only to people who wrote to the Page first. We do not send promotional or bulk messages.

### 4. pages_read_engagement

We use pages_read_engagement to read the connected Page that the owner granted, including its name and access token, which
is required to complete the connection. We also use it to read the Page's own public information (such as about,
description, category, address, phone, website, opening hours and recent posts), so that replies match the business, and to
show the owner their recent posts when they limit a rule to selected posts.

### 5. pages_read_user_content (option A only)

We use pages_read_user_content to read the text of comments that people write under the connected Page's posts, so the
Auto-responder can match a comment against the owner's rules and show it in the owner's inbox. We use these comments only
to answer them.

### 6. pages_manage_engagement (option A only)

We use pages_manage_engagement to publish the Page's reply under a customer's comment, using the rule the owner wrote or the
AI fallback the owner turned on. We do not like, delete or hide comments, and we do not comment on other Pages.

## Notes for the reviewer

Paste after replacing the three values in angle brackets. Type the password only in the dashboard field.

> The website interface can be switched to English from the language menu. Some Auto-responder screens and the Page
> selection screen after Facebook Login are still partly in Arabic; the screen recording has English captions for them.
>
> 1. Open https://dalilacom.com/app/ and sign in with the test account <email> and the password given in this field.
> 2. Open the Responder section. On the "Status" tab, start the free trial. No payment is needed.
> 3. Open "Channels" and press "Connect with a Facebook account (easiest)". Log in with the test user <test user>, grant the
>    permissions and choose the test Page <test Page>.
> 4. On the next screen, press the connect button under the Page name. The connection appears under "My connections".
> 5. Open "Rules" and add a rule: keyword `price`, fixed reply `Our prices start at 5 dollars.`
> 6. From a second test user, send the test Page a Messenger message containing `price`. The reply arrives in Messenger.
> 7. Open "Inbox" to see the message and the reply.
> 8. (Option A only) In the rule form, press "Load my posts" to see the Page's posts. From the second test user, comment
>    `price` under a post. The reply appears under the comment.
> 9. To disconnect, open "Channels" and press "Stop" or "Delete" under the connection.

## Screen recording

One video of about three minutes, with English captions.

| Step | Show | Permission |
|---|---|---|
| 1 | Sign in at dalilacom.com/app/ | |
| 2 | Responder, Channels, the Facebook connect button, then the Facebook dialog with every requested permission visible | all |
| 3 | Choosing the Page, then the connection under "My connections" | pages_show_list, pages_manage_metadata, pages_read_engagement |
| 4 | Adding the keyword rule | |
| 5 | A second account sends a message; the reply arrives in Messenger; the Inbox shows both | pages_messaging |
| 6 | "Load my posts" in the rule form | pages_read_engagement |
| 7 | Option A: a comment, then the reply under it, then the Inbox | pages_read_user_content, pages_manage_engagement |
| 8 | Deleting the connection, then the privacy policy and data deletion pages | pages_manage_metadata |

## Data handling answers (draft: the owner confirms each one before pasting)

- **What we receive:** the list of Pages the owner grants, Page access tokens, the Page's public information and posts, and
  the messages (and comments, in option A) sent to the connected Page with the sender's ID and, for comments, name.
- **Why:** only to connect the Page and to answer its customers.
- **Storage:** in our database. Connection keys are stored encrypted. Conversations are kept in the business owner's inbox.
- **Processors:** our hosting and database providers, and AI providers when a reply is written by AI. The privacy policy
  names examples of the AI providers.
- **Selling and advertising:** we do not sell this data and do not use it for advertising.
- **Deletion:** deleting a connection deletes its recorded conversations. Instructions: https://dalilacom.com/data-deletion.html

The exact list of providers, their countries and any retention period are not confirmed here. Check them when the form asks.

## URLs

| Item | Value |
|---|---|
| Privacy policy | https://dalilacom.com/privacy.html |
| Terms | https://dalilacom.com/terms.html |
| Data deletion instructions | https://dalilacom.com/data-deletion.html |
| Data deletion callback | https://dalilacom.com/legal/facebook/data-deletion |

## Still needed before pressing Submit

- [ ] Option A or B chosen, and the dashboard draft trimmed to match.
- [ ] The live site works with its database again (`/categories` answered 500 on 2026-11-28).
- [ ] App settings checked: icon, category and the URLs above.
- [ ] `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` set on the live server (the owner enters them).
- [ ] `META_PUBLIC_ACCESS=true` on the live server for the whole review, so the reviewer's normal account can connect.
- [ ] Reviewer account, Facebook test users and a test Page ready.
- [ ] The whole flow tested on the live site, then recorded.
