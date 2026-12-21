const root = document.getElementById( "app-host" ).attachShadow( { mode: "open" } );
root.innerHTML = `<style>iframe { position: absolute; left: 40px; top: 40px; width: 500px; height: 300px; border: 0; }</style><iframe id="tab" src="/frame-page.html?name=First"></iframe>`;
window.navigateTab = ( url ) => root.getElementById( "tab" ).src = url;
