if (!process.send) throw new Error('Electron RunAsNode did not expose IPC');
process.send({ node: process.version, electronAsNode: process.env.ELECTRON_RUN_AS_NODE === '1' }, () => process.disconnect());
