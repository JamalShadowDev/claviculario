'use strict';
document.getElementById('marca').innerHTML = ICONE_CHAVE + ' Claviculário';
document.querySelector('#marca svg').style.cssText = 'width:30px;height:30px;color:#b07d12';

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const erro = document.getElementById('erro');
  const botao = document.getElementById('entrar');
  erro.textContent = ''; botao.disabled = true;
  try {
    const r = await api('/auth/login', { metodo: 'POST', corpo: { login: login.value, senha: senha.value } });
    Sessao.gravar({ token: r.token, login: r.login, role: r.role });
    const volta = new URLSearchParams(location.search).get('volta');
    // Só aceita caminhos internos (evita redirecionar para outro site).
    location.href = volta && /^\/[\w./-]*$/.test(volta) && !volta.startsWith('//') ? volta : '/';
  } catch (x) {
    erro.textContent = x.message;
    botao.disabled = false;
  }
});
