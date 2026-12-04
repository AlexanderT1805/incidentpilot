# Sandbox acceptance / Проверка в тестова среда

1. Deploy both variants with **separate databases**. For a live run use a new Sentry project, empty sandbox GitHub repository and a test Slack channel. Configure separate OAuth callbacks as needed. Keep production credentials and data out.
2. Commit and push the baseline and regression from the example. Set DEMO_RELEASE to the regression SHA. Send the fixture checkout request. Expect status 500 and a captured Sentry event ID; verify the event in Sentry.
3. Wait for the next poll (or press **Sync Sentry now** for diagnosis). Confirm the incident appears without a manual action in the actual timed run. Inspect Sentry evidence and the exact GitHub SHA. Verify model hypotheses explicitly distinguish evidence from inference.
4. Confirm the consent screen on a clean DB, then enable AI as an admin. Confirm a member cannot administer it. Run analysis again and check history.
5. Approve once. Verify one GitHub issue in the targeted sandbox repository and one Slack issue notification linking back to the incident. Repeat the request; count remains one. For ambiguous delivery test disconnects in a controlled mock, and verify reconciliation never posts blindly. Reject a different incident; no new issue should appear.
6. Replace a credential with an invalid sandbox value and check audit, then restore it. Test availability separately via mocks. A missing commit should yield insufficient evidence, not an invented reference. Repeat the live test on Docker using a new Sentry issue so prior open issues and links are not mistaken for new ones.

Do not label the project “live verified” or record a live walkthrough until these checks have passed. The local automated suite is not proof of provider access or cloud deployment.
