import '../../ui/ui.css';
import { render } from 'preact';
import { isAndroidBrowser } from '../../core/platform';
import { Options } from './Options';

if (isAndroidBrowser(navigator.userAgent)) document.documentElement.dataset.mobile = 'true';

render(<Options />, document.getElementById('app')!);
