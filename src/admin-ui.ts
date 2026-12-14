import html from './ui/admin.html';

export const adminPage = (authed: boolean) => html.replace('data-authed="0"', `data-authed="${authed ? '1' : '0'}"`);
