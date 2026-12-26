// A page with a PIN, as a person makes it.
export const PIN = '135790';

/** Opens the window that asks for the new PIN, and gives it. */
export async function askForPin(page) {
  await page.getByRole('button', { name: 'Proteger com PIN' }).click();
  return page.getByRole('dialog', { name: 'Proteger página com bloqueio' });
}

/** Puts a PIN on the page that is open. */
export async function protect(page) {
  const dialog = await askForPin(page);
  for (const label of ['Novo PIN dígito 1 de 6', 'Confirmar PIN dígito 1 de 6']) {
    await dialog.getByLabel(label).focus();
    await page.keyboard.type(PIN);
  }
  await dialog.getByRole('button', { name: 'Salvar proteção' }).click();
  await dialog.waitFor({ state: 'detached' });
}
