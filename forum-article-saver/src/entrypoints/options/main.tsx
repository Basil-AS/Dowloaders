import { androidRuntime } from '../../core/platform-runtime';
import { ConfirmProvider } from '../../ui/ConfirmDialog';
import '../../ui/ui.css';
import { render } from 'preact';
import { isAndroidBrowser } from '../../core/platform';
import { Options } from './Options';

if (isAndroidBrowser(navigator.userAgent)) document.documentElement.dataset.mobile = 'true';
void androidRuntime().then(m=>{if(m)document.documentElement.dataset.mobile='true';});

render(<ConfirmProvider><Options /></ConfirmProvider>, document.getElementById('app')!);
