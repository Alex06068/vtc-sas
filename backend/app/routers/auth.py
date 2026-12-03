from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy import func
from sqlalchemy.orm import Session
from passlib.context import CryptContext
from jose import jwt, JWTError
from datetime import datetime, timedelta
from typing import Optional
import traceback
from ..database import get_db
from ..models import User
from ..schemas import UserCreate, Token

router = APIRouter()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")

SECRET_KEY = "your-super-secret-key-change-this-in-production"
ALGORITHM = "HS256"

def hash_password(password: str) -> str:
    return pwd_context.hash(password[:72])

def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain[:72], hashed)

def require_role_email_domain(email: Optional[str], role: str) -> None:
    allowed_domains = {"student": "stu.example.com", "teacher": "vtc.example.com"}
    domain = allowed_domains.get(role)
    local_part, separator, email_domain = (email or "").rpartition("@")
    if domain and (not local_part or not separator or email.count("@") != 1 or email_domain != domain):
        raise HTTPException(
            status_code=400,
            detail=f"{role.capitalize()} accounts require an email ending in @{domain}.",
        )

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(hours=24)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
        if username is None:
            raise HTTPException(status_code=401, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    return user

def require_teacher(current_user: User = Depends(get_current_user)):
    if current_user.role != "teacher":
        raise HTTPException(status_code=403, detail="Teacher role required")
    return current_user

@router.get("/me")
def get_me(current_user: User = Depends(get_current_user)):
    return {
        "id": current_user.id,
        "username": current_user.username,
        "email": current_user.email,
        "role": current_user.role
    }

@router.post("/register", response_model=Token)
def register(user: UserCreate, db: Session = Depends(get_db)):
    try:
        username = user.username.strip().lower()
        email = user.email.strip().lower()
        role = (user.role or "student").strip().lower()
        if role not in ("student", "teacher"):
            raise HTTPException(status_code=400, detail="Role must be student or teacher.")
        require_role_email_domain(email, role)
        existing_email = db.query(User).filter(func.lower(User.email) == email).first()
        if existing_email:
            if role == "teacher" and existing_email.role != "teacher":
                if not verify_password(user.password, existing_email.hashed_password):
                    raise HTTPException(
                        status_code=400,
                        detail="Email already registered. Enter the password for your existing account.",
                    )
                existing_email.role = "teacher"
                db.commit()
                db.refresh(existing_email)
                token = create_access_token({"sub": existing_email.username})
                return {"access_token": token, "token_type": "bearer"}
            raise HTTPException(
                status_code=400,
                detail="Email already registered. Sign in with your existing account.",
            )
        existing_username = db.query(User).filter(User.username == username).first()
        if existing_username:
            raise HTTPException(status_code=400, detail="Username already registered")
        
        hashed = hash_password(user.password)
        db_user = User(
            username=username,
            email=email,
            hashed_password=hashed,
            role=role
        )
        db.add(db_user)
        db.commit()
        db.refresh(db_user)
        
        token = create_access_token({"sub": db_user.username})
        return {"access_token": token, "token_type": "bearer"}
    except HTTPException:
        raise
    except Exception as e:
        print("Register error:", traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Internal error: {str(e)}")

@router.post("/login", response_model=Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    identifier = form_data.username.strip()
    user = db.query(User).filter(User.username == identifier).first()
    if user is None:
        user = db.query(User).filter(func.lower(User.email) == identifier.lower()).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    
    token = create_access_token({"sub": user.username})
    return {"access_token": token, "token_type": "bearer"}
