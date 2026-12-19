# Hospital APACHE II records editor

The existing APACHE II web app owns scoring, submission and LIST. Its historic Remove button edited only the local mortality queue. This separate Google Workspace web app supports deletion by named operators with spreadsheet editor permission. The shared APACHE II connection key cannot authorize deletion.

## One-time setup by a hospital Workspace administrator

1. In a separate Google Apps Script project create Code.gs and Confirm.html from this folder. Use the V8 runtime. Keep all settings in script properties.
2. Set EDITORS to a comma-separated list of approved staff work email addresses. Grant these accounts edit permission only for the relevant workbooks.
3. Set a property such as SHEET_2026-12 for each active month. Supply the verified main workbook ID, the exact tab name and nine exact header names in the order returned by LIST. Use the following structure with your actual names and IDs. Never put identifiers or credentials into the website repository.

```json
{"book":"WORKBOOK_ID","tab":"TAB_NAME","columns":["UHID","Patient name","Age","Sex","Diagnosis","Admission date","APACHE II","Predicted mortality","Mortality"]}
```

4. Deploy as a web app running as the user accessing it. Restrict it to the hospital domain. Give approved operators the resulting /exec address. Confirm the deployment owner and test on an isolated synthetic workbook before enabling any live month.
5. In APACHE II open Records, enter the hospital connection key and choose a month. Select the row and choose Delete selected. Paste the approved editor address in the warning. Verify the signed-in Google account, UHID and date on the second screen, then explicitly confirm. Closing either screen before final confirmation cancels the operation.

The editor checks the nine displayed values exactly against LIST, including dates and percentages. A difference in display formats stops deletion. Align the test workbook with the LIST display formats before enabling the feature. It checks the full row and headers again before removal. The short-lived confirmation cannot be reused. The script lock serializes deletions made in this project. Direct edits and sorting by other tools do not take this lock. Avoid concurrent changes during verification.

The editor removes the entire row from the selected main tab only. Spreadsheet copies, backups and local submission receipts have separate lifecycles. Follow hospital retention and reconciliation procedures. The original website's shared credential remains exposed in its legacy client. Restrict and rotate it with the owner of the original deployment.
