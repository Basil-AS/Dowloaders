import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { customsInput,productPricing,type CustomsSnapshot } from '../core/customs';
import { pricingText } from '../core/price-total';
import type { Product } from '../core/price-watch';
import { CurrencyPreview } from './CurrencyPreview';

/** Shared headline in all three marketplace panels. */
export function CustomsPreview({product,ru,compact=false}:{product:Product;ru:boolean;compact?:boolean}){
  const input=customsInput(product);
  const [snapshot,setSnapshot]=useState<{product:Product;value:CustomsSnapshot}|null>(null);
  useEffect(()=>{
    let active=true;setSnapshot(null);
    if(input.quoteRub==null&&input.automatic&&input.priceRub!=null){
      void browser.runtime.sendMessage({type:'price-watch',action:'customs-preview',product})
        .then((r:{customs?:CustomsSnapshot}|undefined)=>{if(active&&r?.customs)setSnapshot({product,value:r.customs});},()=>{});
    }
    return()=>{active=false;};
  },[product]);
  const t=productPricing(product,null,snapshot?.product===product?snapshot.value:null),label=pricingText(t,ru);
  const money=(n:number|null)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-GB')+(product.currency==='RUB'?' ₽':product.currency?' '+product.currency:'');
  return <div class="product-total">
    <strong class="product-total-amount num">{label.amount}</strong>
    <CurrencyPreview price={t.displayAmount} currency={product.currency} ru={ru}/>
    {!compact&&<>
      <p class="muted small">{label.label} · {label.payment}</p>
      <p class="muted small">{label.duty}</p>
      {product.price!=null&&t.paymentBasis!=='regular'&&<p class="muted small">{ru?'Обычная цена: ':'Regular price: '}{money(product.price)}</p>}
      {product.originalPrice!=null&&product.originalPrice!==product.price&&<p class="muted small">{ru?'До скидки: ':'Before discount: '}<del>{money(product.originalPrice)}</del></p>}
    </>}
  </div>;
}
