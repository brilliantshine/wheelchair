# Linear

### How do I connect Linear?

Open **Settings → Linear**. Register Wheelchair with your workspace once using the prefilled Linear app form, then copy and paste the client ID and save it. If you cannot register the app, ask a workspace admin to save the form and send you the client ID. Choose **Sign in** and finish in Linear. If Linear says an admin must approve the app, ask an admin, then sign in again.

Source: `viewer/pages/settings-categories.js:12`, `viewer/pages/linear-settings.js:46-48`, `viewer/pages/linear-settings.js:54-60`, `viewer/pages/linear-settings.js:75`

### What if the connection ends or the address changes?

If the sign-in ends, choose **Reconnect**. When no posts are waiting, you can connect another account directly. If posts are waiting, reconnect as the same person in the same workspace; to connect another account, sign out first and drop those posts. If reconnecting keeps failing because the app was removed or changed in Linear, choose **Change client ID**. When Settings shows a new return address, add it to the app in Linear and choose **I added it**. If Settings says **Linear is unreachable**, you need do nothing; Wheelchair keeps trying. You can simply try a cancelled or refused sign-in again.

Source: `viewer/pages/linear-settings.js:47-50`, `viewer/pages/linear-settings.js:67-76`, `viewer/pages/linear-settings.js:93`, `viewer/app/linear/signin.js:95-104`, `viewer/app/linear/writes.js:84-85`

### What happens when I sign out?

Choose **Sign out** and confirm. Waiting posts are dropped; a post already being sent may still reach Linear. If Linear could not be told to revoke access, Wheelchair clears its sign-in anyway and tells you that you can remove Wheelchair in Linear's settings.

Source: `viewer/pages/linear-settings.js:77-79`, `viewer/app/linear/signin.js:168-188`, `viewer/app/linear/writes.js:92-95`

### What stays on this computer?

Wheelchair keeps the client ID and return addresses, sign-in tokens and account details, and waiting posts in its local state. Settled post receipts are kept for 30 days to recognize repeated requests. The folder is readable only by your own account. An agent that can read your files directly could open the saved sign-in. See [how to report a problem](threads.md#how-do-i-report-a-problem) for what problem reports filter and how to review one.

Source: `viewer/app/linear/registration.js:9-10`, `viewer/app/linear/registration.js:27-38`, `viewer/app/linear/signin.js:13`, `viewer/app/linear/signin.js:103-104`, `viewer/app/linear/index.js:23`, `viewer/app/linear/writes.js:10`, `viewer/app/linear/writes.js:61`, `viewer/app/linear/writes.js:110-121`

### Can I see Linear issues here?

Not yet. This connection provides the groundwork for later features; it does not show Linear issues or notice changes in Linear.

Source: `viewer/app/linear/routes.js:10-34`, `viewer/pages/linear-settings.js:65-79`, `viewer/app/linear/index.js:41-55`
