/** Shared user-facing export errors. Never display raw storage internals. */
export function collectionExportErrorLabel(error:unknown,ru:boolean):string{
  const code=error instanceof Error?error.message:'';
  if(code==='RECORDING_STORAGE_EXPORT_CHANGED'||code==='OZON_STORAGE_EXPORT_CHANGED'||code==='RECORDING_CHANGED')
    return ru?'Запись изменилась. Приостановите сбор и повторите.':'Recording changed. Pause capture and retry.';
  if(code==='EMPTY_RECORDING')return ru?'Нет собранных данных.':'No recorded data.';
  return ru?'Не удалось подготовить файл. Повторите.':'Could not prepare file. Retry.';
}
