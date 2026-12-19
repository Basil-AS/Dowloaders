/** Remove the small Markdown syntax used by compact collection serializers. */
export function plainTextFromMarkdown(markdown:string){
  return markdown
    .replace(/^#{1,6}\s+/gm,'')
    .replace(/^\s*[-*]\s+/gm,'')
    .replace(/^\s*~{3}[\w-]*\s*$/gm,'')
    .replace(/\*\*(.*?)\*\*/g,'$1')
    .replace(/\*(.*?)\*/g,'$1');
}
