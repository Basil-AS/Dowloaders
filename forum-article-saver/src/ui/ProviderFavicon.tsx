import { browser } from 'wxt/browser';

const faviconFiles:Record<string,string>={
  ozon:'ozon-ru.png',wb:'wildberries-ru.png',ali:'aliexpress-ru.png',yandexmarket:'market-yandex-ru.png',lavka:'lavka-yandex-ru.png',
  dns:'dns-shop-ru.png',citilink:'citilink-ru.png',vkusvill:'vkusvill-ru.png',perekrestok:'perekrestok-ru.png',ulybka:'r-ulybka-ru.png',
  ggsel:'ggsel-net.png',plati:'plati-market.png',amazon:'amazon-ae.png',noon:'noon-com.png',carrefour:'carrefouruae-com.png',jumbo:'jumbo-ae.png',
  virgin:'virginmegastore-ae.png',sharafdg:'sharafdg-com.png',emax:'emaxme-com.png',
  habr:'habr-com.png',reddit:'reddit-com.png',fourpda:'4pda-to.png',discourse:'discourse-org.png',ntc:'ntc-party.png',xda:'xdaforums-com.png',github:'github-com.png',
  chatgpt:'chatgpt-com.png',claude:'claude-ai.png',gemini:'gemini-google-com.png',aistudio:'aistudio-google-com.png',deepseek:'chat-deepseek-com.png',
  googleplay:'play-google-com.png',rustore:'rustore-ru.png',appgallery:'appgallery-huawei-com.svg',chromewebstore:'chromewebstore-google-com.png',
  firefoxaddons:'addons-mozilla-org.png',edgeaddons:'microsoftedge-microsoft-com.png',
};
const extensionRoot=browser.runtime.getURL('/store.html').replace(/\/store\.html$/,'');

export function ProviderFavicon({provider,label}:{provider:string;label:string}){
  const file=faviconFiles[provider];
  return file
    ? <img class="provider-favicon" src={`${extensionRoot}/favicons/${file}`} alt="" aria-hidden="true" loading="lazy" decoding="async" />
    : <span class="provider-favicon provider-favicon-fallback" aria-hidden="true">{label.slice(0,1).toUpperCase()}</span>;
}
