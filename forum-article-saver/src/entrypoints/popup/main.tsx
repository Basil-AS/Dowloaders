import { ConfirmProvider } from '../../ui/ConfirmDialog';
import '../../ui/ui.css';
import { render } from 'preact';
import { isAndroidBrowser } from '../../core/platform';
import { App } from './App';

if (isAndroidBrowser(navigator.userAgent)) document.documentElement.dataset.mobile = 'true';

render(<ConfirmProvider><App /></ConfirmProvider>, document.getElementById('app')!);
