# naIShare Operations

## Recommended Scheduling Model

Use both schedulers, but give them different roles.

### Windows Task Scheduler

Primary execution layer.

- Runs `ingest` reliably even when Codex is closed.
- Best for actual database refresh work.
- Recommended cadence: every 3 hours.

### Codex Automation

Secondary review layer.

- Summarizes the latest ingest state.
- Flags failures or unexpected ingest results.
- Best for reporting and oversight rather than being the main execution path.
- Recommended cadence: daily at 9:00 AM local time.

## Why This Split Works

- `naIShare` already performs differential ingest.
- Running multiple times is usually cheap when nothing changed.
- The PowerShell runner adds a simple lock file so overlapping runs do not step on each other.

## Windows Task Scheduler

### Script to Run

Use:

- `S:\tools\codex\naIShare\ops\run-ingest.ps1`

The script:

- moves to the project directory
- writes timestamped logs under `data/logs`
- creates a temporary lock file under `data/runtime`
- runs `npm.cmd run ingest`

### Manual Test

Before registering a scheduled task:

```powershell
powershell -ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"
```

Then confirm:

- a log file exists in `S:\tools\codex\naIShare\data\logs`
- the ingest output looks normal
- no stale `ingest.lock` file remains in `S:\tools\codex\naIShare\data\runtime`

### Suggested Task Scheduler Settings

- Program/script:

```text
C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
```

- Add arguments:

```text
-ExecutionPolicy Bypass -File "S:\tools\codex\naIShare\ops\run-ingest.ps1"
```

- Start in:

```text
S:\tools\codex\naIShare
```

### Suggested Trigger

- Repeat task every: `3 hours`
- For a duration of: `1 day`
- Enabled: `true`

## schtasks Example

If you prefer CLI registration:

```powershell
schtasks /Create /TN "naIShare Ingest" /SC HOURLY /MO 3 /TR "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -ExecutionPolicy Bypass -File \"S:\tools\codex\naIShare\ops\run-ingest.ps1\"" /F
```

## Codex Automation

Recommended role:

- do not replace Windows scheduling
- review ingest behavior once per day
- surface failures or suspiciously low ingest counts

Recommended daily prompt responsibilities:

- inspect recent `data/logs`
- summarize the latest successful ingest
- mention failures if any
- optionally suggest re-running ingest if needed

## Operational Notes

- If you switch embedding providers, run a manual `ingest` once after the change.
- If `ingest_version` changes in code, the next run may reindex many files.
- If you want even stronger overlap protection later, a database advisory lock can be added.

