# Ops Hub on Apple Watch

Layout A, "One thing at a time" (Tim, Dec 25 2026): it opens on what needs you
most with its button; the crown turns to Timers, Breaks and Floor. Team Leads
and up, signed in once with the clock-in PIN. The hub's side is
`watch_api.py`.

- `Shared/Hub.swift`: what the hub answers and what the watch makes of it (tested).
- `Shared/HubClient.swift`: the calls and the sign-in cookie, shared with the watch face.
- `App/`: the app. `Widget/`: the line on the watch face. `Tests/`: `Hub.swift` alone.
- `project.yml`: XcodeGen makes the Xcode project from it; the project isn't committed.

On a Mac: `brew install xcodegen && cd watch && xcodegen && open OpsHubWatch.xcodeproj`.
Without one, `.github/workflows/watch.yml` builds it, runs the tests and keeps
pictures of every page (made-up names, `App/Demo.swift`) as an artifact.

Still to come, once there is an Apple Developer account: signing and TestFlight
(the watch-only app needs its iPhone container target and the App Group
registered), and Apple push, so a buzz never goes off for a timer someone else
just reset.
