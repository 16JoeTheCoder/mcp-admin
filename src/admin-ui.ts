import html from './ui/admin.html';

export const adminPage = (authed: boolean) =>
  html.replace('<body data-authed="0">', `<body data-authed="${authed ? '1' : '0'}">`);
