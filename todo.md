## Pending:

[ ] - Watch https://github.com/supabase/supabase-js/issues/1400 and migrate out of @next version to stable release. Currently necesary due to Supabase compatibility error with Expo SDK53.

[ ] - Watch https://github.com/software-mansion/react-native-screens/issues/432 and migrate out of the nightly version. Currently necessary due to headerRight not working with Expo SDK53.

[ ] - Analytics: fix screen tracking. The published version sends no `$screen` (last one in PostHog: 2025-09-22). The `ExpoRouterScreenTracker` in `app/_layout.tsx` is still uncommitted; ship it, and send the route pattern (`/post/[id]`) instead of the filled-in path (`/post/abc123`), using `useSegments()` or a normalizer, so every post/profile doesn't count as a different screen. Check in PostHog that `$screen` arrives after the release.

[ ] - Analytics: add `posthog.capture` for the main flows (onboarding/CAGR login done, class added, agenda/calendar viewed, menu viewed, event created/viewed, community post created, profile set up), so we can see which features people actually use and build paths/funnels in PostHog. Check why `error_cagr_authentication` never showed up in PostHog.

[ ] - talvez nao deixar trocar o campus so inferir ali da matricula mesmo

[ ] - feature de marcar se vc vai na festa
