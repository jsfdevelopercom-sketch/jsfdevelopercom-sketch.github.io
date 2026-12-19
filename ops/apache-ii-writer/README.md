# Admission guard for the existing Sheets receiver

This helper belongs in the current APACHE II Google Apps Script project. The GitHub Pages deployment cannot install it. The website already reads the latest two rows before sending. This additional lock prevents two devices from both passing their reads and writing the same admission through the same receiver.

1. Add AdmissionGuard.gs to the existing receiver. Keep the existing authentication, validation, header checks and server-side selection of the IST monthly sheet.
2. Wrap the actual synchronous append in the existing writer. Supply the verified one-based column indexes from its header mapping. The following example assumes one header row and uses placeholder variable names.

```js
const result = withAdmissionGuard_(monthlySheet, validatedRow,
  {uhid: uhidColumn, admitDate: admissionDateColumn}, () => {
    monthlySheet.appendRow(validatedRow);
    return {ok: true, month: month};
  });
```

3. Return the result through the existing JSON or HTML bridge response. Replace the original append with the guarded call. Avoid a second append, nested locks or a success response before the write completes. If there is already a script lock, keep just one around the entire check and append. Keep any required mirror operation separate from the primary append and idempotent.
4. On a synthetic workbook, send the same admission concurrently from two clients. Expect one row and one duplicate response. Verify a different admission date remains eligible and the same date with edited fields is blocked. Update the existing web app deployment after these checks.

All writers must share this script lock. It cannot serialize direct spreadsheet edits, other Apps Script projects or independent copies. The matching scope is one monthly tab. This helper never deletes a row.
