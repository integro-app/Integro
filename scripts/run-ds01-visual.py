"""Single fail-closed visual contract for PRs. All browser fixtures use fictional data."""
from pathlib import Path
import argparse,json,re,subprocess,sys,time
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser(description="Executa as regressões transversais DS-01 sem Firebase.")
parser.add_argument("--chromium",help="Executável Chromium; padrão: instalação local do Playwright")
parser.add_argument("--output",type=Path,default=Path("ds01-visual-result"))
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
out=args.output.resolve()
out.mkdir(parents=True,exist_ok=True)
chromium=args.chromium
if not chromium:
    with sync_playwright() as pw:
        chromium=pw.chromium.executable_path
chromium=str(Path(chromium).resolve())
if not Path(chromium).is_file():
    raise SystemExit("Chromium ausente: instale playwright e chromium antes do contrato visual.")

# Paths and sizes are the fixtures' observed scope, not a claim of authenticated
# coverage. Every script asserts the relevant behavior, not screenshot pixels.
suites=[
    ("atlas-vetor-layout","validate-atlas-vetor-layout.py","atlas-vetor-layout.json",16,90),
    ("atlas-vetor-rotas","validate-atlas-vetor-routes.py","atlas-vetor-rotas.json",146,120),
    ("atlas-vetor-acesso","validate-atlas-vetor-access.py","atlas-vetor-acesso.json",30,120),
    ("contrato-oito-paineis","validate-ds01-visual.py","contrato.json",32,90),
    ("legados-supervisor-recuperacao","validate-ds01-legacy-visual.py","legados",16,90),
    ("cabecalhos-gavetas","validate-cabecalhos-gavetas.py","cabecalhos.json",48,120),
    ("ficha-cliente-cabecalho","validate-cliente-cabecalho.py","ficha-cabecalho.json",4,90),
    ("equipes-caixas-refino","validate-equipes-caixas-refino.py","equipes-caixas-refino.json",3,90),
    ("seletor-periodo","validate-period-picker.py","seletor-periodo.json",2,90),
    ("busca-unica-filtros","validate-busca-unica.py","busca-unica.json",28,120),
    ("ficha-cliente-edicao","validate-cliente-foto-visual.py","ficha-edicao.json",4,90),
    ("lead-vendedor-atendimento","validate-lead-vendedor.py","lead-vendedor.json",2,90),
    ("cliente-vendedor-formulario","validate-vendedor-cliente-form-visual.py","formulario-vendedor",4,90),
    ("financeiro-visao-geral","validate-cfe-overview-visual.py","visao-financeira",4,90),
    ("abertura-progressiva","validate-cfe-opening-performance.py","abertura-progressiva.json",3,90),
    ("configuracoes-estado-ativo","validate-atlas-vetor-configuracoes.py","configuracoes-estado-ativo.json",33,120),
    ("clientes-rolagem","validate-clientes-rolagem-visual.py","rolagem-clientes.json",4,180),
    ("cards-loading-empty","validate-cards-estados-visual.py","cards-estados.json",4,90),
]
report=[]
started=time.monotonic()
for name,script,artifact,expected,timeout in suites:
    begin=time.monotonic()
    path=root/"scripts"/script
    log=out/(name+".log")
    cmd=[sys.executable,str(path),"--chromium",chromium,"--output",str(out/artifact)]
    try:
        with log.open("w",encoding="utf-8") as f:
            run=subprocess.run(cmd,cwd=root,stdout=f,stderr=subprocess.STDOUT,timeout=timeout,check=False)
        code=run.returncode
    except subprocess.TimeoutExpired:
        code=124
        with log.open("a",encoding="utf-8") as f:f.write("\nTempo limite atingido; suíte NÃO aprovada.\n")
    elapsed=round(time.monotonic()-begin,2)
    # A missing evidence artifact is a failure even if a script erroneously exits zero.
    evidence=out/artifact
    if code==0 and not evidence.exists():code=125
    observed=0
    if code==0:
        try:
            if evidence.is_file():
                records=json.loads(evidence.read_text(encoding="utf-8"))
                observed=len(records) if isinstance(records,list) else 0
            else:
                observed=sum(bool(re.search(r"\bPASS(?:\:|\s*$)",line)) for line in log.read_text(encoding="utf-8",errors="replace").splitlines())
        except (OSError,ValueError):
            observed=0
        if observed!=expected:
            code=126
            with log.open("a",encoding="utf-8") as f:f.write(f"\nCobertura incompleta: {observed}/{expected}.\n")
    status="PASS" if code==0 else "FAIL"
    report.append({"suite":name,"script":script,"status":status,"exit_code":code,"seconds":elapsed,"expected_combinations":expected,"observed_combinations":observed,"artifact":artifact,"log":log.name})
    print(f"{status}: {name} ({elapsed}s)",flush=True)
    if code:
        print("\n".join(log.read_text(encoding="utf-8",errors="replace").splitlines()[-12:]),flush=True)
    (out/"summary.json").write_text(json.dumps({"suites":report,"seconds":round(time.monotonic()-started,2)},indent=2,ensure_ascii=False))
failures=[x for x in report if x["exit_code"]]
passed=sum(x["observed_combinations"] for x in report if not x["exit_code"])
print(f"{len(report)-len(failures)}/{len(suites)} suítes; {passed}/{sum(s[3] for s in suites)} combinações previstas passaram.",flush=True)
raise SystemExit(1 if failures else 0)
