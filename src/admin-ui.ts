import html from './ui/admin.html';
import landingHtml from './ui/landing.html';
import tokens from './ui/tokens.css';

export const adminPage = (authed: boolean) =>
  html.replace('<body data-authed="0">', `<body data-authed="${authed ? '1' : '0'}">`);

export const tokensCss = tokens;

// Landing for / (ModuSkill). Placeholders are filled per request; skill count comes from D1.
export const landingPage = (origin: string, skills: number) => {
  const host = origin.replace(/^https?:\/\//, '');
  return landingHtml
    .replaceAll('{{ORIGIN}}', origin)
    .replaceAll('{{HOST}}', host)
    .replaceAll('{{SKILLS_N}}', String(skills))
    .replaceAll('{{SKILLS}}', skills.toLocaleString('en-US'));
};
