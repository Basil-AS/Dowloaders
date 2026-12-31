import type { DiagnosticEvent } from './diagnostics';
export type Severity='info'|'success'|'warning'|'error';
const SUCCESS=new Set(['OK','DONE','READY']);
const INFO=new Set(['RUN','WAIT']);
const WARNING=new Set(['PAUSED','BLOCKED','CANCELLED','PARTIAL','WARNING','RATE_LIMIT','HTTP 401','HTTP 403','HTTP 429','VERIFICATION','CACHE_UNAVAILABLE','OPEN_CARD_REQUIRED','HTML_SHELL','INTERRUPTED','NAVIGATED']);
export function diagnosticSeverity(e:DiagnosticEvent):Severity{
  if(SUCCESS.has(e.code))return 'success';
  if(INFO.has(e.code))return 'info';
  if(WARNING.has(e.code)||e.httpStatus===429||e.httpStatus===403)return 'warning';
  return 'error';
}
export const severityLabel=(severity:Severity,ru:boolean)=>ru?({info:'Ход работы',success:'Успех',warning:'Предупреждение',error:'Ошибка'})[severity]:({info:'Progress',success:'Success',warning:'Warning',error:'Error'})[severity];
const stages:Record<string,string>={phase:'Задача',request:'Запрос',html:'Ответ HTML', 'render-start':'Открытие карточки','render-result':'Карточка загружена','queue-result':'Результат очереди',discover:'Обнаружение', 'price-check':'Проверка цены',cache:'Кэш',download:'Загрузка',parse:'Разбор и сборка',control:'Управление',messaging:'Связь с вкладкой',gate:'Ограничение запросов',capture:'Чтение страницы',storage:'Хранилище',lifecycle:'Состояние вкладки',delivery:'Сохранение файла',progress:'Прогресс'};
const reasons:Record<string,string>={OK:'Выполнено',RUN:'Выполняется',DONE:'Готово',READY:'Файл подготовлен',FAILED:'Операция не выполнена',PAUSED:'Приостановлено',BLOCKED:'Сайт ограничил доступ',CANCELLED:'Отменено',WAIT:'Ожидание',RATE_LIMIT:'Ограничение частоты запросов',INTERRUPTED:'Предыдущая задача прервана',STORAGE_ERROR:'Ошибка записи или чтения хранилища',CONTROL_FAILED:'Команда управления не выполнена',CACHE_UNAVAILABLE:'Постоянный кэш недоступен, используется резервный',BUFFER_LIMIT:'Лимит временного буфера',TIMEOUT:'Превышено время ожидания',PRICE_UNSTABLE:'Цена не стабилизировалась при загрузке',MARKETPLACE_COOLDOWN:'Защитная пауза площадки',WARNING:'Готово с предупреждениями',BUSY:'Вкладка уже выполняет задачу',MESSAGING:'Нет связи с обработчиком',NO_POSTS:'Не найдены сообщения в HTML',PAGINATION:'Не удалось определить страницы',WRONG_PAGE:'Ответ относится к другой странице',SITE_ERROR:'Страница ошибки сайта',VERIFICATION:'Страница проверки доступа',HTTP_ERROR:'HTTP-ошибка',REQUEST_FAILED:'Сетевой запрос не выполнен',NO_MESSAGES:'Сообщения не найдены',NO_ARTICLE:'Статья не найдена',INJECT_FAILED:'Не удалось подключить скрипт',NO_RESPONSE:'Скрипт не ответил',UNSUPPORTED:'Страница не поддерживается',PARTIAL:'Данные неполные',HTML_SHELL:'HTML без содержимого карточки',DETAILS_MISSING:'Данные карточки не найдены',IDENTITY_MISMATCH:'Ответ относится к другой карточке',SKU_MISMATCH:'Вариант товара не совпадает',SKU_UNVERIFIED:'Вариант товара не подтверждён',REDIRECTED:'Перенаправление',NOT_HTML:'Получен не HTML',TOO_LARGE:'Ответ слишком большой',NAVIGATED:'Вкладка перешла на другую страницу',TAB_UNAVAILABLE:'Вкладка недоступна',PERMISSION:'Нет разрешения',NO_PRICE:'Цена не найдена',OPEN_CARD_REQUIRED:'Откройте карточку товара',NETWORK_ERROR:'Ошибка сети',UNAVAILABLE:'Данные недоступны',HELPER_ACTIVATED:'Вспомогательная вкладка стала активной'};
const commands:Record<string,string>={start:'Начать',stop:'Остановить',clear:'Очистить',add:'Добавить',resume:'Продолжить',pause:'Пауза',mode:'Режим сбора','listing-mode':'Режим выдачи','listing-rescan':'Повторный поиск','retry-partial':'Дочитать карточки',cancel:'Отменить',copy:'Копировать',download:'Скачать'};
export const diagnosticStage=(stage:string,ru:boolean)=>ru?stages[stage]??stage:stage;
export const diagnosticReason=(e:DiagnosticEvent,ru:boolean)=>ru?reasons[e.code]??e.code:e.code.replaceAll('_',' ');
export function diagnosticDetails(e:DiagnosticEvent,ru:boolean):string{
  return [
    e.tabId!=null?(ru?'вкладка ':'tab ')+e.tabId:null,
    e.taskId?(ru?'задача ':'task ')+e.taskId.slice(-12):null,
    e.command?(ru?commands[e.command]??e.command:e.command):null,
    e.item?(/^(?:1_)?\d+$/.test(e.item)?'#'+e.item:e.item):null,e.page!=null?(ru?'стр. ':'page ')+e.page:null,
    e.interruption?(ru?({closed:'Вкладка закрыта',discarded:'Вкладка выгружена',loading:'Началась загрузка страницы',
      replaced:'Запущена другая задача','receiver-idle':'Обработчик свободен','receiver-changed':'Сменилась задача во вкладке'})[e.interruption]:e.interruption):null,
    e.total!=null&&e.total>0?(e.done??0)+'/'+e.total:e.done!=null?String(e.done):null,
    e.failed?(ru?'ошибок ':'errors ')+e.failed:null,
    (e.httpStatus??e.detail?.status)!=null?'HTTP '+(e.httpStatus??e.detail?.status):null,
    e.durationMs!=null?(e.durationMs/1000).toFixed(2)+(ru?' с':' s'):null,
    e.waitMs!=null?(ru?'ожидание ':'wait ')+Math.ceil(e.waitMs/1000)+(ru?' с':' s'):null,
    e.discovered!=null?(ru?'найдено ':'found ')+e.discovered:null,
    e.detail?.bytes!=null?Math.round(e.detail.bytes/1024)+(ru?' КБ':' KB'):null,
    e.detail?.skeleton?'skeleton':null,e.catalog,e.platform,e.layout,
  ].filter(x=>x!=null&&x!=='').join(' · ');
}
export interface DiagnosticFilter{site:string;severity:string;tab:string;task:string}
export function filterDiagnostics(events:DiagnosticEvent[],filter:DiagnosticFilter){
  return events.filter(e=>(!filter.site||e.site===filter.site)&&(!filter.severity||diagnosticSeverity(e)===filter.severity)&&(!filter.tab||String(e.tabId)===filter.tab)&&(!filter.task||e.taskId===filter.task));
}
export function diagnosticLine(e:DiagnosticEvent,ru:boolean){
  return new Date(e.at).toISOString()+' ['+severityLabel(diagnosticSeverity(e),ru)+'] '+e.site+' · '+diagnosticStage(e.stage,ru)+' · '+diagnosticReason(e,ru)+' ('+e.code+')'+(diagnosticDetails(e,ru)?' · '+diagnosticDetails(e,ru):'');
}
