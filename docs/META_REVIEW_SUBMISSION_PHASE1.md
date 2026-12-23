# Meta App Review: texts to paste (messaging)

Prepared 2026-11-28 from the code. `META_APP_REVIEW.md` stays the background document; where the two differ, check this one.

## Scope of this submission

Owner's decisions (2026-11-28): Facebook first, Instagram afterwards. This submission is messages, post comments and
business management: blocks 1 to 7 below. `public_profile` is granted automatically. A business owner's login dialog asks
for these seven permissions (`metaScopes()` in `src/services/metaOAuth.service.ts`); only an admin is also asked for the
Instagram ones. Publishing posts is not requested. The three Instagram permissions were added to the app on 2026-11-28 and
then taken out of the submission draft the same day; they stay in the app, ready for testing.

`business_management` is used only to list the Pages owned by the business portfolios the person manages
(`businessPages()`), because Facebook can leave those Pages out of the normal Page list.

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
owner typing in our inbox. When the owner adds a private message to a rule, we also send that one private reply to a person
who commented on the Page's post, as a reply to that comment. We reply only to people who wrote or commented first. We do
not send promotional or bulk messages.

### 4. pages_read_engagement

We use pages_read_engagement to read the connected Page that the owner granted, including its name and access token, which
is required to complete the connection. We also use it to read the Page's own public information (such as about,
description, category, address, phone, website, opening hours and recent posts), so that replies match the business, and to
show the owner their recent posts when they limit a rule to selected posts.

### 5. pages_read_user_content

We use pages_read_user_content to read the text of comments that people write under the connected Page's posts, so the
Auto-responder can match a comment against the owner's rules and show it in the owner's inbox. We use these comments only
to answer them.

### 6. pages_manage_engagement

We use pages_manage_engagement to publish the Page's reply under a customer's comment, using the rule the owner wrote or the
AI fallback the owner turned on. We also use it to hide a comment that contains one of the words the owner listed for
hiding. We do not like or delete comments, and we do not comment on other Pages.

### 7. business_management

Many businesses own their Facebook Page through a business portfolio, and such a Page can be missing from the list of
Pages a person manages. We use business_management to list the business portfolios of the person who logs in and the Pages
those portfolios own, so that the owner can connect their business Page. We only read these lists. We do not create, change
or delete anything in the portfolio, and we do not access ad accounts.

## Notes for the reviewer

Paste after replacing the three values in angle brackets. Type the password only in the dashboard field.

> The website interface can be switched to English from the language menu. The Page selection screen after Facebook Login
> follows the browser language, so set the browser to English. Plan names and text typed by people may appear in Arabic.
>
> 1. Open https://dalilacom.com/app/ and sign in with the test account <email> and the password given in this field.
> 2. Open the Responder section. No payment and no trial are needed: an account without a plan uses the limited free plan, which allows one connection per channel type and automatic replies with rules.
> 3. Open "Channels" and press "Connect with a Facebook account (easiest)". Log in with the test user <test user>, grant the
>    permissions and choose the test Page <test Page>.
> 4. The next screen also lists Pages owned by your business portfolio. Press the connect button under the Page name. The connection appears under "My connections".
> 5. Open "Rules" and add a rule: keyword `price`, fixed reply `Our prices start at 5 dollars.`
> 6. From a second test user, send the test Page a Messenger message containing `price`. The reply arrives in Messenger.
> 7. Open "Inbox" to see the message and the reply.
> 8. In the rule form, press "Load my posts" to see the Page's posts. From the second test user, comment
>    `price` under a post. The reply appears under the comment.
> 9. To disconnect, open "Channels" and press "Stop" or "Delete" under the connection.

## Screen recording

One video of about three minutes, with English captions.

| Step | Show | Permission |
|---|---|---|
| 1 | Sign in at dalilacom.com/app/ | |
| 2 | Responder, Channels, the Facebook connect button, then the Facebook dialog with every requested permission visible | all |
| 3 | Choosing the Page, then the connection under "My connections" | pages_show_list, pages_manage_metadata, pages_read_engagement, business_management (use a test Page owned by a business portfolio) |
| 4 | Adding the keyword rule | |
| 5 | A second account sends a message; the reply arrives in Messenger; the Inbox shows both | pages_messaging |
| 6 | "Load my posts" in the rule form | pages_read_engagement |
| 7 | A comment, then the reply under it, then the Inbox | pages_read_user_content, pages_manage_engagement |
| 8 | Deleting the connection, then the privacy policy and data deletion pages | pages_manage_metadata |

## Data handling answers (draft: the owner confirms each one before pasting)

- **What we receive:** the list of Pages the owner grants (including those owned by their business portfolios), Page access tokens, the Page's public information and posts, and
  the messages and comments sent to the connected Page with the sender's ID and, for comments, name.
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

- [x] The three Instagram permissions removed from the submission draft (2026-11-28).
- [x] A test Page that is owned by a business portfolio, to show business_management. Checked 2026-12-02: the Page "منصة دليلكم Dalilacom" (ID 1427696977090276) is owned by the portfolio "Anas Abdulaziz", the only Page in it. It is also the Page connected to the responder. The portfolio listing itself (`businessPages()`) is not yet shown on the live site: that happens in the connect flow (delete the connection, connect again).
- [x] Comment replies and a portfolio-owned Page tested on the live site (2026-12-02): a test user commented on a post, the Page answered under the comment and sent the private reply with the commenter's real name. The connect flow (delete, then "Connect with a Facebook account") was repeated by the owner and ended with the connection running. Not yet seen: the reviewer's own normal account doing the flow, and the portfolio Page list screen with the final permission dialog recorded.
- [x] The live site works with its database again (`/categories`, `/geo/countries` and `/health` answered 200 on 2026-12-02).
- [ ] App icon (`brand-kit/logo/meta-app-icon-1024.png`) saved in App settings, Basic. The category was saved on
      2026-11-28; saving the icon failed twice that day with "Something Went Wrong". The other required fields, the OAuth
      redirect and the Messenger webhook were in place.
- [ ] `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` set on the live server (the owner enters them).
- [ ] `META_PUBLIC_ACCESS=true` on the live server for the whole review, so the reviewer's normal account can connect.
- [ ] Reviewer account, Facebook test users and a test Page ready.
- [ ] The whole flow tested on the live site, then recorded. The video script `META_REVIEW_VIDEO_SCRIPT.md` still shows three permissions and must be extended to the seven above (comments, post list, portfolio Pages) before recording.
- [ ] Plans (2026-12-02): the reviewer account must connect and answer with the free plan, so check that the free plan in the admin allows at least one connection and one rule (the defaults do), and that `META_PUBLIC_ACCESS` is on.

## Later: Instagram review

Not part of this submission. Also needed then: reviewer and video steps for an Instagram direct message and a comment.

- [ ] Instagram webhook: add the callback URL `https://dalilacom.com/hooks/meta` with the verify token (the owner types it),
      then subscribe `messages` and `comments`. On 2026-11-28 the Instagram settings showed no callback URL.
- [x] A message the customer unsends (`is_deleted` in the `messages` webhook) is erased from storage: conversation, inbox,
      notifications, and the phone, email and flow answers read from it (`src/services/responderUnsend.service.ts`).
      Still to be tried with a real Instagram message.
- [ ] An Instagram professional account linked to the test Page.

### 8. instagram_basic

After the owner connects a Facebook Page that has a linked Instagram professional account, we use instagram_basic to read
that account's ID, username, profile information and recent posts, so the owner can choose the account, limit a rule to
selected posts, and get replies that match the business.

### 9. instagram_manage_messages

We use instagram_manage_messages to receive the direct messages customers send to the connected Instagram professional
account and to send the reply in the same conversation, from the owner's rule, the AI fallback the owner turned on, or the
owner typing in our inbox. We reply only to people who wrote first. We do not send promotional or bulk messages.

### 10. instagram_manage_comments

We use instagram_manage_comments to read comments on the connected account's posts and to publish the reply under a
comment, using the owner's rule or the AI fallback the owner turned on, and to hide a comment that contains one of the
words the owner listed for hiding. We do not delete comments.
