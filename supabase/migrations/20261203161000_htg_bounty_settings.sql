-- Bounty defaults (D48): every account is new at launch, so 7 days, not 14.
update app.settings set value = '7' where key = 'bounty_accepter_min_age_days';
update app.settings set value = '"https://media.giphy.com/media/xUOxf8CpSuMLEvYoIE/giphy.gif"'
where key = 'bounty_dm_gif_url';
