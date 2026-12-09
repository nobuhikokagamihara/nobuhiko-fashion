import 'dotenv/config';
import { createApp } from './app';

const { app, config } = createApp();

app.listen(config.port, '0.0.0.0', () => {
  console.info(
    JSON.stringify({
      event: 'SERVER_STARTED',
      port: config.port,
      nodeEnv: config.nodeEnv,
      paymentMode: config.paymentMode,
    })
  );
});
