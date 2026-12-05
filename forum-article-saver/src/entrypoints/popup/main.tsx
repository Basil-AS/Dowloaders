import '../../ui/ui.css';
import { render } from 'preact';
import { isAndroidBrowser } from '../../core/platform';
import { App } from './App';

if (isAndroidBrowser(navigator.userAgent)) document.documentElement.dataset.mobile = 'true';

render(<App />, document.getElementById('app')!);
