const esc = require('./escape');

module.exports = ({ inviteUrl }) => ({
  subject: 'You have been invited as an admin',
  html: `
    <p>Hi,</p>
    <p>You have been invited to join the store as an admin. Use the link below to set your name and password. It expires in 48 hours and works once:</p>
    <p><a href="${esc(inviteUrl)}">Accept invite</a></p>
    <p>If you were not expecting this, you can ignore this email.</p>
  `,
})