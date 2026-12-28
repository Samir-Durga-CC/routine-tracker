# Routine & EMI Tracker

A phone app (PWA) with no server, no login and no cost. Your data stays on your phone.

**Routine**
- Tick routines each day. The time you ticked is saved.
- 🔥 streaks, total days, 14-day chart, 30-day grid, and week-on-week trend.
- Counter type (e.g. Mala: 1 round) with − / +.
- Goal circle: "Dream lost whole day" gains **+1% for every 3 days in a row**, reaching 100% at 300 days. Missing a day drops it to 0% (any routine can have this).
- Use ‹ on Today to fill in a day you missed.

**EMI**
- Loan name, EMI amount, EMI day of month, first EMI month, number of EMIs.
- Shows next due date, days left, EMIs paid / left, amount left, end month, total EMI.
- Banner (and a phone notification, if allowed) when an EMI is due within 3 days.
- **📅 Add reminders** saves every EMI date to your phone calendar with an alert one day before — this works even when the app is closed.

**Notes**
- Create as many notes as you like: text or checklist, colours, pin to top, search. Saved as you type.

**Backup:** More → Export backup (do it now and then; clearing the browser clears the data).

## Put it on your phone (free, GitHub Pages)

1. Create a new **public** repo on github.com, e.g. `routine-tracker` (no README).
2. In this folder:

```powershell
git init -b main
git add .
git commit -m "Routine & EMI tracker"
git remote add origin https://github.com/<your-username>/routine-tracker.git
git push -u origin main
```

3. On GitHub: repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, folder `/ (root)` → Save.
4. After ~1 minute open `https://<your-username>.github.io/routine-tracker/` on your phone.
5. Install it:
   - **Android (Chrome):** ⋮ menu → *Install app* / *Add to Home screen*.
   - **iPhone (Safari):** Share → *Add to Home Screen*.

To ship a change later: edit, then `git add . ; git commit -m "update" ; git push`. When you change files, bump `CACHE` in `sw.js` (`routine-v2`, …) so phones pick up the new version.

## Files
`index.html` page · `style.css` look · `app.js` all logic · `sw.js` offline · `manifest.json` + `icons/` install.
