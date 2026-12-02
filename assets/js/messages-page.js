import { initializeMarketplace } from './marketplace-ui.js?v=21';
import { initializeInbox } from './messaging-ui.js';

initializeInbox(initializeMarketplace(() => {}));
