# TaskBoard

Une todo list avec une API Node.js et une base PostgreSQL.
Elle tourne en local avec Docker Compose, et sur Kubernetes avec minikube.

![Architecture](docs/architecture.png)

## Auteurs

| Membre | Partie |
| --- | --- |
| Paul Goujet | A, web |
| Quentin Labourdette | B, base et infra |

Le déploiement et les tests sont faits ensemble.

## Prérequis

Docker Desktop, minikube, kubectl et Git.

Testé avec ces versions :

| Outil | Version |
| --- | --- |
| Docker | 29.0.1 |
| minikube | v1.39.0 |
| kubectl | v1.37.2 |
| Kubernetes | v1.37.0 |
| Kustomize | v5.8.1 |

Sous Windows, lancez les commandes depuis Git Bash. Les tests T3 et T5 utilisent
des boucles bash qui ne passent pas dans PowerShell.

## Lancement en local

```bash
cp .env.example .env
docker compose up --build
```

Puis ouvrez http://localhost:3000

Le `.env` contient le mot de passe de la base. Il n'est jamais commité.

## Déploiement sur Kubernetes

### 1. Démarrer le cluster

```bash
minikube start --driver=docker --cni=calico --cpus=2 --memory=4096 --kubernetes-version=v1.37.0
```

L'option `--cni=calico` est obligatoire. Sans elle les NetworkPolicy sont acceptées
mais jamais appliquées

### 2. Construire l'image et la donner au cluster

```bash
docker build -t taskboard-web:1.0.2 ./app
minikube image load taskboard-web:1.0.2
```

minikube a son propre moteur de conteneurs. Sans le `image load`, les pods restent
bloqués en `ErrImagePull`.

### 3. Créer le namespace et le Secret

```bash
kubectl apply -f k8s/00-namespace.yaml
kubectl create secret generic db-credentials -n taskboard \
  --from-literal=DB_PASSWORD='<un-mot-de-passe-long>'
```

Le Secret se crée à la main. Il n'est pas dans le dépôt, seul le modèle
`k8s/11-secret.example.yaml` l'est.

### 4. Déployer le reste

```bash
kubectl apply -k k8s/
```

C'est bien `-k` et pas `-f k8s/`. Avec `-f`, kubectl essaie d'appliquer
`kustomization.yaml` comme un objet et ça échoue.

### 5. Accéder à l'application

```bash
minikube service web -n taskboard --url
```

La commande affiche une URL. Sous Windows elle ouvre un tunnel, donc laissez
ce terminal ouvert. Dans les autres terminaux :

```bash
URL=<l-url-affichee>
```

## Les tests

### T1, tout est prêt en moins de 2 minutes

```bash
kubectl get all -n taskboard
kubectl wait --for=condition=Ready pod --all -n taskboard --timeout=120s
```

Les 3 pods passent en Ready.

### T2, accès depuis le navigateur

```bash
curl.exe -s $URL/healthz
curl.exe -s $URL/readyz
curl.exe -s $URL/api/info
```

Réponses attendues : `ok`, `ready`, et le nom du pod.
Dans le navigateur, le nom du pod change quand on rafraîchit.

### T3, écriture et lecture

```bash
for i in 1 2 3; do
  curl.exe -s -X POST $URL/api/tasks -H "Content-Type: application/json" -d "{\"titre\":\"Tache $i\"}"
  echo
done
curl.exe -s $URL/api/tasks
```

### T4, persistance

```bash
kubectl delete pod db-0 -n taskboard
kubectl get pods -n taskboard -w
curl.exe -s $URL/api/tasks
```

Les tâches sont toujours là. Le pod recree rattache le même PVC.

### T5, auto réparation sans coupure

Dans un terminal :

```bash
while true; do curl.exe -s $URL/api/info; echo; sleep 1; done
```

Dans un autre :

```bash
kubectl get pods -n taskboard -l tier=web
kubectl delete pod <un-pod-web> -n taskboard
```

La boucle ne doit afficher aucune erreur. L'autre réplique répond pendant
que le Deployment recrée le pod supprimé.

### T6, readiness

```bash
kubectl scale statefulset db --replicas=0 -n taskboard
kubectl get pods -n taskboard -w
curl.exe -i $URL/readyz
kubectl scale statefulset db --replicas=1 -n taskboard
```

Les pods web passent à `0/1` mais `RESTARTS` reste à 0, et ils reviennent seuls.
`/healthz` ne touche pas la base, donc la liveness reste verte.

### T7, isolation de la base

```bash
kubectl get svc -n taskboard
```

`db` est en ClusterIP avec `5432/TCP` seul, sans port ouvert vers l'extérieur.

### T8, aucun secret en clair

```bash
git grep -n -i -E "password|passwd" -- . ':!*.md'
git log -p | grep -i "DB_PASSWORD="
docker history --no-trunc taskboard-web:1.0.2 | grep -i password
docker image inspect taskboard-web:1.0.2 --format '{{.Config.Env}}'
```

On ne trouve que des références au nom de la variable, aucune valeur.

Un Secret n'est pas chiffré, juste encodé :

```bash
kubectl get secret db-credentials -n taskboard -o jsonpath='{.data.DB_PASSWORD}' | base64 -d
```

### T9, rolling update et rollback

Modifiez le titre dans `app/public/index.html`, puis :

```bash
docker build -t taskboard-web:1.1.0 ./app
minikube image load taskboard-web:1.1.0
```

Passez `image: taskboard-web:1.1.0` dans `k8s/30-web-deployment.yaml`, puis :

```bash
kubectl apply -k k8s/
kubectl rollout status deployment/web -n taskboard
kubectl rollout history deployment/web -n taskboard
kubectl rollout undo deployment/web -n taskboard
```

Laissez tourner la boucle du T5 pendant toute la mise à jour. Les pods sont
remplacés un par un, et la boucle continue de répondre sans une seule erreur.
C'est ça qui prouve qu'il n'y a pas de coupure.

Attention après le `undo`. Le cluster est bien revenu en 1.0.2, mais le fichier
`k8s/30-web-deployment.yaml` dit toujours 1.1.0. Le dépôt ne décrit donc plus ce
qui tourne vraiment. Remettez `image: taskboard-web:1.0.2` dans le fichier.

## Bonus : vérifier la NetworkPolicy

Seuls les pods qui portent le label `tier=web` ont le droit de joindre la base.

Un pod sans label doit être bloqué :

```bash
kubectl run test-intrus --rm -i --restart=Never -n taskboard \
  --image=postgres:16-alpine -- pg_isready -h db -p 5432 -t 5
```

Attendu : `db:5432 - no response`

Le même pod avec le label `tier=web` doit passer :

```bash
kubectl run test-web --rm -i --restart=Never -n taskboard --labels=tier=web \
  --image=postgres:16-alpine -- pg_isready -h db -p 5432 -t 5
```

Attendu : `db:5432 - accepting connections`

Si les deux répondent `accepting connections`, c'est que le cluster n'a pas
Calico. La règle est alors acceptée mais jamais appliquée.

## Nettoyage

```bash
kubectl delete namespace taskboard
minikube delete
```

Le premier supprime tout le projet, PVC compris. Le second supprime le cluster.
