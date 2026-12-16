module.exports = {
  apps: [
    {
      name: 'al-bazar',
      cwd: __dirname,
      // Go through the guarded launcher so PM2 cannot skip the production preflight.
      script: 'scripts/start-production.cjs',
      interpreter: 'node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 4000,
      max_restarts: 10,
      min_uptime: '10s',
      listen_timeout: 10000,
      kill_timeout: 30000,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
