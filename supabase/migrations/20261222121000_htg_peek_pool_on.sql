-- Peek Pool goes live for everyone (D57), alongside Bounties, for the App Store submission.
update app.settings set value = 'true'::jsonb where key = 'peek_pool_enabled';
