import esc from "./escape.js";

export default ({ name }) => ({
  subject: "Welcome!",
  html: `<p>Hi ${esc(name)}, welcome aboard. Your account is ready.</p>`,
});
