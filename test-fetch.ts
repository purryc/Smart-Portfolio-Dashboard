fetch('http://localhost:3000/api/auth/status').then(res => res.text()).then(console.log).catch(console.error);
