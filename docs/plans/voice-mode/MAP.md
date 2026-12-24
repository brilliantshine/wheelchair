# Map: voice mode

The thread page already has two distinct interaction routes: ordinary composer text goes through `/messages`, while a question answer goes through that card's `/cards/:id/press` endpoint. Voice transcription should populate the active text surface and submit through that surface's existing action; speech output can consume the browser's polled transcript and card rendering data. The popup composer is separate UI with the same message and card routes.

The relevant browser-local setting is `enter-sends` in localStorage; hub preferences are separate. Viewer pages use a restrictive CSP allowing same-origin connections, with no explicit microphone `Permissions-Policy` found. Tailscale serve supplies the HTTPS origin to the same viewer server/hub. No browser speech API use exists in the checked viewer tree.

See [voice browser surfaces](../../maps/voice-browser-surfaces.md) for the flow, current file references, test coverage, and unchecked scope.
