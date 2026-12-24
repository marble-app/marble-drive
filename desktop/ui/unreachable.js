// The page a tab shows when the drive doesn't answer. It keeps the address it
// was opening, offers it again, and tries on its own when the Mac's network
// comes back.
const params = new URLSearchParams(location.search);
const url = params.get('url') || '';
const again = document.querySelector('.again');
if (/^https?:\/\//.test(url)) again.href = url;
document.querySelector('.why').textContent = params.get('why') || '';
addEventListener('online', () => {
  if (/^https?:\/\//.test(url)) location.href = url;
});
