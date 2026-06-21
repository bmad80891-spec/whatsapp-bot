const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('baileys_auth_info');
    const sock = makeWASocket({ auth: state, printQRInTerminal: true });

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        if(qr) { console.log('امسح الكود:'); qrcode.generate(qr, {small: true}); }
        if(connection === 'close') {
            const shouldReconnect = lastDisconnect.error?.output?.statusCode!== DisconnectReason.loggedOut;
            if(shouldReconnect) startBot();
        } else if(connection === 'open') { console.log('✅ البوت شغال'); }
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const m = messages[0];
        if (!m.message || m.key.fromMe) return;
        const msg = m.message.conversation || m.message.extendedTextMessage?.text;
        const from = m.key.remoteJid;
        if (msg === '.بوت') await sock.sendMessage(from, { text: 'شغال على تريمكس 🔥' });
    });
}
startBot();
