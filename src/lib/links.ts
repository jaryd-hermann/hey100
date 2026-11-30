import { config } from './config';

/** Public web pages (invites, share cards). htg.chat carries the app's universal links. */
export const WEB = config.webUrl ?? 'https://htg.chat';

export const inviteLink = (code: string) => `${WEB}/i/${code}`;
export const shareLink = (id: string) => `${WEB}/a/${id}`;
