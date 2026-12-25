const env = {
  NODE_ENV: 'production',
  // Only nginx may reach the app. Anyone else could fake X-Forwarded-For, which the rate
  // limits rely on.
  HOST: '127.0.0.1'
};

module.exports = {
  apps: [
    {
      name: 'p2-form-app',
      script: 'server.js',

      // Keep one instance in fork mode. The guard against filing the same return twice
      // (routes/form.js) lives in the memory of a single process; a second instance or
      // cluster mode would let a double click reach NSWS twice.
      instances: 1,
      exec_mode: 'fork',

      autorestart: true,
      watch: false,

      // Sized for a 512 MB - 1 GB droplet; the app needs about 120 MB under load. Left to
      // itself V8 lets garbage pile up (200 MB and more) before collecting it.
      node_args: '--max-old-space-size=192 --max-semi-space-size=2',
      // V8 aborts on a full heap at about 250 MB of process memory, cutting off open
      // requests. Stay below that, so that PM2 restarts the app gracefully first.
      max_memory_restart: '220M',

      // On a restart the app finishes open requests, and an NSWS call can take 30 s.
      kill_timeout: 40000,

      // Production for every way of starting it, so that a plain "pm2 restart" cannot
      // switch to development mode. env_production serves the "--env production" flag.
      env,
      env_production: env,

      // Rotated by logrotate, see logrotate.conf.
      error_file: './logs/error.log',
      out_file: './logs/out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      // Prevent crash loops from eating CPU.
      min_uptime: '5s',
      max_restarts: 10,
      restart_delay: 4000
    }
  ]
};
