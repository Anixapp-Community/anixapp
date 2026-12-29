import './styles/notification-banner.scss';
import { installUiAppearance } from './stores/ui-appearance';
import { mountNotificationBanner } from './views/notification-banner';

installUiAppearance(false);
const app = document.getElementById('app');
if (app) mountNotificationBanner(app);
